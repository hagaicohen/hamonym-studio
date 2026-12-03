"""Offline semantic evidence, independent of the Studio document contract."""
import re
from hashlib import sha256
from urllib.parse import urljoin

import soupsieve
import tinycss2
from bs4 import NavigableString, Tag

from .common import editorial, key, url
from .legacy_html import BLOCKED, TAGS, REGIONS, dom_path, explicitly_hidden, parse_dom

STYLE = set("""display grid grid-template-columns grid-template-rows grid-auto-flow grid-column grid-row
flex flex-direction flex-wrap flex-basis order gap row-gap column-gap justify-content align-items align-self
width min-width max-width height min-height max-height aspect-ratio box-sizing margin margin-inline margin-block
padding padding-inline padding-block background-color border border-width border-color border-style border-radius
text-align direction color font-size font-weight font-family line-height object-fit object-position""".split())
EXCLUDED = ('script,style,template,noscript,form,input,textarea,select,object,embed,'
            '#last-top-contributors,.last-top-contributors,#pills-contributors,#pills-comments')
METRIC = re.compile(r'₪\s*([\d,]+(?:\.\d+)?)')
PROPOSALS = {'ranked-link-group': {'story-columns', 'linked-card-list'}}


def declarations(tokens):
    result = []
    for item in tinycss2.parse_declaration_list(tokens, skip_comments=True, skip_whitespace=True):
        if item.type != 'declaration':
            continue
        name, value = item.lower_name, tinycss2.serialize(item.value).strip()
        if (name in STYLE or name.startswith(('margin-', 'padding-'))) and len(value) <= 200 and not re.search(r'url\s*\(', value, re.I):
            result.append({'property': name, 'value': value, 'important': item.important})
    return result


def rules(tokens, conditions=()):
    for rule in tokens:
        if rule.type == 'at-rule' and rule.lower_at_keyword in {'media', 'supports', 'layer'} and rule.content:
            condition = '@' + rule.lower_at_keyword + ' ' + tinycss2.serialize(rule.prelude).strip()
            yield from rules(tinycss2.parse_rule_list(rule.content, skip_comments=True, skip_whitespace=True),
                             (*conditions, condition))
        elif rule.type == 'qualified-rule' and (properties := declarations(rule.content)):
            yield tinycss2.serialize(rule.prelude).strip(), list(conditions), properties


def source_url(base, value):
    if not value:
        return None
    try:
        return url(urljoin(base, value))
    except ValueError:
        return None


def semantic_layout(raw, base, stylesheets=(), *, classifications=()):
    dom = parse_dom(raw)
    root = dom.select_one('.campaign-single-page') or dom.body or dom
    excluded = {id(node) for tag in root.select(EXCLUDED) for node in (tag, *tag.descendants)}
    matched, css_rules, coverage = {}, [], []
    sheets = [(source, data) for source, data in stylesheets]
    sheets.extend((f'{base}#inline-style-{i}', tag.get_text().encode())
                  for i, tag in enumerate(dom.select('style'), 1))
    for source, data in sheets:
        unsupported = 0
        for selector, conditions, properties in rules(tinycss2.parse_stylesheet_bytes(
                data, skip_comments=True, skip_whitespace=True)[0]):
            try:
                targets = [tag for tag in root.select(selector) if id(tag) not in excluded]
            except (soupsieve.SelectorSyntaxError, NotImplementedError):
                unsupported += 1
                continue
            if not targets:
                continue
            index = len(css_rules)
            css_rules.append({'source': source, 'selector': selector, 'conditions': conditions,
                              'declarations': properties})
            for tag in targets:
                matched.setdefault(id(tag), []).append(index)
        coverage.append({'source': source, 'sha256': sha256(data).hexdigest(),
                         'unsupportedSelectors': unsupported})
    nodes = {}

    def visit(tag, parent=None):
        if id(tag) in excluded or tag.name in BLOCKED:
            return None
        path = dom_path(tag)
        node_id = key('layout', base, path)
        heading = bool(re.fullmatch(r'h[1-6]', tag.name))
        cls = tag.get('class', [])
        role = REGIONS.get(tag.get('id')) or ('heading' if heading else TAGS.get(tag.name, tag.name))
        if tag.name in {'i', 'svg'} and (tag.name == 'svg' or any(c.startswith(('fa-', 'icon-')) for c in cls)):
            role = 'icon'
        node = {'id': node_id, 'parent': parent, 'role': role, 'children': [],
                'source': {'path': path, 'tag': tag.name, 'id': tag.get('id'), 'classes': cls,
                           'explicitlyHidden': explicitly_hidden(tag)},
                'presentation': {'rules': matched.get(id(tag), []), 'inline': declarations(tag.get('style', ''))},
                'mapping': {'status': 'unassessed'}}
        nodes[node_id] = node
        for child in tag.children:
            if isinstance(child, Tag):
                if linked := visit(child, node_id):
                    node['children'].append(linked)
            elif isinstance(child, NavigableString) and child.__class__ is NavigableString:
                if value := editorial(str(child), 4000):
                    node['children'].append({'text': value})
        if heading:
            node['level'] = int(tag.name[1])
        if tag.name in {'img', 'iframe', 'video', 'svg'}:
            node['media'] = {k: tag[k] for k in ('width', 'height', 'viewBox', 'alt') if tag.has_attr(k)}
            if target := source_url(base, tag.get('data-src') or tag.get('src')):
                node['media']['sourceUrl'] = target
        fragment = next(((attr, tag[attr]) for attr in ('data-bs-target', 'data-target', 'href')
                         if tag.has_attr(attr) and re.fullmatch(r'#[\w-]+', tag[attr])), None)
        if fragment and tag.name in {'a', 'button'}:
            attribute, target = fragment
            destination = root.find(id=target[1:])
            node['action'] = {'kind': 'fragment', 'fragment': target,
                              'sourceAttribute': attribute,
                              'status': 'observed' if destination and id(destination) not in excluded else 'unresolved'}
        elif tag.name == 'a':
            target = source_url(base, tag.get('href'))
            node['action'] = {'kind': 'navigate', 'sourceUrl': target,
                              'status': 'observed' if target else 'unsupported', 'sourceAttribute': 'href'}
        elif tag.name == 'button' or tag.get('role') == 'button':
            node['action'] = {'kind': 'legacy-control', 'status': 'unresolved'}
        if node['children'] and all(isinstance(item, dict) for item in node['children']):
            rendered = tag.get_text(' ', strip=True)
            if token := METRIC.fullmatch(rendered):
                node['observation'] = {'raw': rendered, 'value': token[1].replace(',', ''),
                                       'currency': 'ILS', 'status': 'observed'}
        if tag.name == 'figure':
            child_nodes = [nodes[item] for item in node['children'] if isinstance(item, str)]
            node['figure'] = {'media': [item['id'] for item in child_nodes if item['role'] != 'caption'],
                              'captions': [item['id'] for item in child_nodes if item['role'] == 'caption']}
        if tag.name in {'table', 'button'} or any(isinstance(item, str) for item in node['children']):
            node['mapping'] = {'status': 'unassessed', 'flattening': 'requires-explicit-loss-report'}
        return node_id

    root_id = visit(root)
    groups = []
    for node in nodes.values():
        children = [nodes[item] for item in node['children'] if isinstance(item, str)]
        by_shape = {}
        for child in children:
            shape = tuple(nodes[item]['role'] for item in child['children'] if isinstance(item, str))
            if shape:
                by_shape.setdefault(shape, []).append(child['id'])
        for shape, members in by_shape.items():
            if len(members) > 1:
                group = {'id': key('group', node['id'], *members), 'parent': node['id'],
                         'members': members, 'shape': shape, 'classification': 'repeated-structure',
                         'mapping': {'status': 'unassessed', 'flattening': 'requires-explicit-loss-report'}}
                slots = [[nodes[child] for child in nodes[item]['children'] if isinstance(child, str)]
                         for item in members]
                if shape == ('heading', 'link', 'div') and all(
                        rank['children'] and isinstance(rank['children'][0], dict) and re.fullmatch(r'[1-9]\d*', rank['children'][0].get('text', ''))
                        and link.get('action', {}).get('sourceUrl') and 'observation' in measure
                        for rank, link, measure in slots):
                    group['classification'] = 'ranked-link-group'
                    group['items'] = [{'container': item, 'rank': rank['id'], 'link': link['id'],
                                       'measure': measure['id']}
                                      for item, (rank, link, measure) in zip(members, slots)]
                    group['mapping'] = {'status': 'partial', 'candidate': 'story-columns',
                                        'losses': ['card-boundary', 'navigation', 'responsive-layout', 'rank-appearance']}
                groups.append(group)
    by_id = {group['id']: group for group in groups}
    for proposal in classifications:
        group = by_id.get(proposal.get('group'))
        if not group or proposal.get('candidate') not in PROPOSALS.get(group['classification'], set()):
            raise ValueError('Classification proposal does not match source evidence or known capability')
        group['aiProposal'] = {'candidate': proposal['candidate'], 'status': 'proposed',
                               'evidence': group['members']}
    return {'version': 1, 'source': {'url': base, 'sha256': sha256(raw).hexdigest()}, 'root': root_id,
            'nodes': nodes, 'groups': groups, 'cssRules': css_rules, 'cssCoverage': coverage,
            'limitations': ['matched-declarations-only', 'no-computed-cascade', 'no-script-execution']}
