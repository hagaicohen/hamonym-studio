'use strict';

const { serializeDraft, loadDraft } = require('./v2/archive-document.cjs');
const { requireSuperAdmin: requireV2Admin } = require('./v2/principal.cjs');
const { invalid } = require('./v2/errors.cjs');
const { projectPrivateV2 } = require('./v2/private-preview.cjs');
const { validateMediaUpdates, mergeMedia } = require('./v2/private-media.cjs');
const { validateHistorical, historicalMetrics } = require('./v2/historical-preview.cjs');
const { isVersioned } = require('./v2/format.cjs');
const { createHash } = require('node:crypto');
const pilotReview = require('./pilot-preview-review.json');
const { convertedPreview } = require('./converted-preview.cjs');
const { approvedMetrics, categories, clean, document, fail, locale, metric, slug, uuid } = require('./model');

function createArchiveService(pool, {verifyPrivateObject} = {}) {
  const tables = {
    media: 'archived_revision_media', categories: 'archived_revision_categories',
    organizations: 'archived_revision_organizations', metrics: 'archived_revision_metrics',
  };
  async function transaction(mode, fn) {
    const client = await pool.connect();
    try {
      await client.query(mode === 'reader' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
      await client.query(mode === 'reader' ? 'SET LOCAL ROLE ham_archive_reader' : 'SET LOCAL ROLE ham_archive_writer');
      const value = await fn(client);
      await client.query('COMMIT');
      return value;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }
  const normalize = value => Array.isArray(value) ? value.map(normalize)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,normalize(value[k])]))
      : value;
  const fingerprint = value => createHash('sha256').update(JSON.stringify(normalize(value))).digest('hex');

  async function idempotent(c, actor, key, operation, request, perform) {
    if (key === undefined) return perform();
    if(typeof key!=='string'||!/^[A-Za-z0-9._:-]{8,128}$/.test(key))fail(400,'Invalid Idempotency-Key');
    const digest=fingerprint([operation,request]);
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['archive-http:'+actor+':'+key]);
    const previous=await one(c,'SELECT fingerprint,result FROM archive.archived_http_requests WHERE actor_id=$1 AND request_key=$2',[actor,key]);
    if(previous){
      if(previous.fingerprint!==digest)fail(409,'Idempotency-Key already used');
      return previous.result;
    }
    const result=await perform();
    await c.query('INSERT INTO archive.archived_http_requests(actor_id,request_key,fingerprint,result) VALUES($1,$2,$3,$4)',[actor,key,digest,result]);
    return result;
  }
  const one = async (c, sql, values) => (await c.query(sql, values)).rows[0];
  function identifier(value) {
    if (!uuid.test(value || '')) fail(400, 'Invalid archive identifier');
    return value;
  }
  const queryCampaign = (c, id, lock = false) => one(c,
    'SELECT * FROM archive.archived_campaigns WHERE id=$1' + (lock ? ' FOR UPDATE' : ''), [identifier(id)]);
  async function revision(c, campaignId, rev, publicView) {
    if (!rev) return null;
    const columns = publicView ? 'id,title,excerpt,document,seo,starts_on,ends_on' : '*';
    const r = await one(c, 'SELECT ' + columns + ' FROM archive.archived_campaign_revisions WHERE campaign_id=$1 AND id=$2', [campaignId, identifier(rev)]);
    if (!r) return null;
    const selected = {
      media: 'role,ordinal,asset_ref,alt_text,rights_status,organization_id',
      categories: 'category_key,is_primary',
      organizations: 'organization_id,role,display_name_snapshot,ordinal,approved_link_snapshot',
      metrics: 'metric_key,unit,currency,approved_value,review_state',
    };
    for (const [key, table] of Object.entries(tables)) {
      const fields = publicView ? selected[key] : '*';
      r[key] = (await c.query('SELECT ' + fields + ' FROM archive.' + table + ' WHERE revision_id=$1', [rev])).rows;
    }
    return r;
  }
  function publicDto(c, r) {
    const assets = r.media.filter(a => a.rights_status === 'approved' && validAsset(a.asset_ref));
    return {
      kind: 'archive', id: 'archive:' + c.id, status: 'ended', locale: c.locale, slug: c.slug, title: r.title,
      canonical: '/archive/' + c.locale + '/' + encodeURIComponent(c.slug), excerpt: r.excerpt,
      startsOn: r.starts_on, endsOn: r.ends_on, featured: c.featured_rank != null,
      categories: r.categories, organizations: r.organizations, approvedMetrics: { ...approvedMetrics(r.metrics), animate:r.document?.animateApprovedMetrics === true },
      presentation: { ...document(r.document), media: assets.map(a => ({
        role: a.role, ordinal: a.ordinal, alt: a.alt_text, organizationId: a.organization_id,
        url: '/api/archive/campaigns/' + c.locale + '/' + encodeURIComponent(c.slug) + '/media/' + a.role + '/' + a.ordinal,
      })) },
    };
  }
  function approvedLink(value) {
    if(value==null||value==='')return null;
    try {
      if(typeof value!=='string'||value.length>1200)throw new Error();
      const u=new URL(value);
      if(u.protocol!=='https:'||u.username||u.password)throw new Error();
      return u.href;
    }catch{fail(422,'Invalid approved link');}
  }
  function validAsset(value) { return typeof value === 'string' && /^archive\/[a-zA-Z0-9/_-]+\.(?:jpe?g|png|webp|avif|mp4|webm)$/.test(value); }
  function params(filter, publicView) {
    const values = [];
    const add = x => '$' + values.push(x);
    const parts = [publicView ? "c.status='published'" : 'true'];
    if(filter.locale) parts.push('c.locale='+add(locale(filter.locale)));
    if(filter.status && !publicView) {
      if(!['draft','published','hidden'].includes(filter.status)) fail(400,'Invalid status');
      parts.push('c.status='+add(filter.status));
    }
    if(filter.organization) parts.push('EXISTS (SELECT 1 FROM archive.archived_revision_organizations o WHERE o.revision_id=r.id AND o.organization_id='+add(identifier(filter.organization))+' AND o.role=\'organizer\')');
    if(filter.category) {
      if(!categories.has(filter.category)) fail(400,'Invalid category');
      parts.push('EXISTS (SELECT 1 FROM archive.archived_revision_categories t WHERE t.revision_id=r.id AND t.category_key='+add(filter.category)+')');
    }
    if(filter.q) parts.push("strpos(lower(concat_ws(' ',r.title,r.excerpt,r.story_search_text)),lower("+add(clean(filter.q,120)+'' )+'))>0');
    if(filter.featured === 'true') parts.push('c.featured_rank IS NOT NULL');
    if(filter.year) {
      const year=Number(filter.year);
      if(!Number.isInteger(year)||year<1900||year>2100)fail(400,'Invalid year');
      parts.push('EXTRACT(YEAR FROM COALESCE(r.ends_on,r.starts_on))='+add(year));
    }
    const page = Number(filter.page ?? 1);
    if (!Number.isInteger(page) || page < 1 || page > 1000) fail(400,'Invalid page');
    return { values, add, parts, page };
  }
  async function list(filter, publicView) {
    return transaction(publicView ? 'reader' : 'writer', async c => {
      const p=params(filter,publicView);
      const sort=filter.sort??(filter.featured==='true'?'featured':'recent');
      if(!['recent','oldest','title','featured'].includes(sort))fail(400,'Invalid sort');
      if(filter.cursor&&Number(filter.page??1)!==1)fail(400,'Choose cursor or page');
      const latest=publicView?'c.published_revision_id':'c.draft_revision_id';
      const orders={
        recent:['c.updated_at','DESC','timestamptz'],
        oldest:['c.updated_at','ASC','timestamptz'],
        title:['lower(r.title)','ASC','text'],
        featured:['COALESCE(c.featured_rank,2147483647)','ASC','integer'],
      };
      const [sortColumn,direction,cast]=orders[sort];
      const {cursor:_c,page:_p,...criteria}=filter;
      const scope=fingerprint([publicView,criteria,sort]);
      if(filter.cursor){
        let cursor;
        try{
          if(typeof filter.cursor!=='string'||!/^[-_A-Za-z0-9]{1,1024}$/.test(filter.cursor))throw new Error();
          cursor=JSON.parse(Buffer.from(filter.cursor,'base64url').toString('utf8'));
          if(cursor.scope!==scope||!uuid.test(cursor.id)||typeof cursor.key!=='string'||cursor.key.length>300)throw new Error();
          if(cast==='timestamptz'&&!Number.isFinite(Date.parse(cursor.key)))throw new Error();
          if(cast==='integer'&&(!/^\d+$/.test(cursor.key)||Number(cursor.key)>2147483647))throw new Error();
        }catch{fail(400,'Invalid cursor');}
        const key=p.add(cursor.key)+'::'+cast,id=p.add(cursor.id)+'::uuid';
        p.parts.push('('+sortColumn+(direction==='DESC'?'<':'>')+key+' OR ('+sortColumn+'='+key+' AND c.id>'+id+'))');
      }
      const offset=p.add(filter.cursor?0:(p.page-1)*25);
      const rows=(await c.query(`SELECT c.id,c.locale,c.slug,c.status,c.featured_rank,c.updated_at,r.title,r.excerpt,r.starts_on,r.ends_on,
        (${sortColumn})::text AS cursor_key
        FROM archive.archived_campaigns c JOIN archive.archived_campaign_revisions r ON r.id=${latest}
        WHERE ${p.parts.join(' AND ')} ORDER BY ${sortColumn} ${direction},c.id LIMIT 26 OFFSET ${offset}`,p.values)).rows;
      const last=rows[24], hasMore=rows.length>25;
      const nextCursor=hasMore?Buffer.from(JSON.stringify({scope,id:last.id,key:last.cursor_key})).toString('base64url'):null;
      const items=rows.slice(0,25).map(({cursor_key,...r})=>r);
      return { items: publicView ? items.map(({id,status,featured_rank,...r})=>({...r,id:'archive:'+id,status:'ended',featured:featured_rank!=null})) : items,
        page:filter.cursor?null:p.page, hasMore, nextCursor };
    });
  }
  const findPublic=(c,l,s)=>one(c,"SELECT id,locale,slug,featured_rank,published_revision_id FROM archive.archived_campaigns WHERE status='published' AND locale=$1 AND slug=$2",[locale(l),slug(s)]);
  async function readPublic(l,s) {
    return transaction('reader',async c=>{
      const campaign=await findPublic(c,l,s);
      if(!campaign)fail(404,'Not found');
      const r=await revision(c,campaign.id,campaign.published_revision_id,true);
      if(!r || isVersioned(r.document))fail(404,'Not found');
      return publicDto(campaign,r);
    });
  }
  async function readMedia(l,s,role,ordinal) {
    return transaction('reader',async c=>{
      const campaign=await findPublic(c,l,s);
      if(!campaign)fail(404,'Not found');
      if(!/^\d{1,5}$/.test(String(ordinal)))fail(404,'Not found');
      const published=await revision(c,campaign.id,campaign.published_revision_id,true);
      if(!published || isVersioned(published.document))fail(404,'Not found');
      const asset=await one(c,"SELECT asset_ref FROM archive.archived_revision_media WHERE revision_id=$1 AND role=$2 AND ordinal=$3 AND rights_status='approved'",[campaign.published_revision_id,role,ordinal]);
      if(!validAsset(asset?.asset_ref))fail(404,'Not found');
      return asset.asset_ref;
    });
  }
  async function readAdmin(id, includeSources=false) {
    return transaction('writer',async c=>{
      const campaign=await queryCampaign(c,id);
      if(!campaign)fail(404,'Not found');
      const draft=await revision(c,id,campaign.draft_revision_id,false);
      const sources=includeSources?(await c.query(`SELECT id,source_key_id,fingerprint,extractor_version,captured_at,
        jsonb_build_object('title',payload->'title','categories',payload->'categories','metricEvidence',payload->'metricEvidence') AS evidence
        FROM archive.archived_campaign_sources WHERE campaign_id=$1 ORDER BY captured_at DESC LIMIT 50`,[id])).rows:undefined;
      return { campaign, draft, sources };
    });
  }
  async function preview(id, r, { draftOnly = false } = {}) {
    return transaction('writer',async c=>{
      const campaign=await queryCampaign(c,id);
      if(!campaign || (draftOnly && (campaign.status !== 'draft' || campaign.published_revision_id)))fail(404,'Not found');
      const draft=await revision(c,id,r||campaign.draft_revision_id,false);
      if(!draft?.sealed_at || isVersioned(draft.document))fail(404,'Not found');
      const dto=publicDto(campaign,{...draft,media:[]});
      dto.canonical=null;
      if (campaign.status === 'draft' && !campaign.published_revision_id &&
          draft.id === campaign.draft_revision_id && Object.hasOwn(pilotReview, id)) {
        const review = pilotReview[id];
        const states = new Map(draft.metrics.map(row => [row.metric_key, row.review_state]));
        const proposed = review.metrics.values.filter(value => !states.has(value.key) || states.get(value.key) === 'pending');
        const previewMetrics = approvedMetrics([
          ...draft.metrics,
          ...proposed.map(value => ({
            metric_key: value.key, unit: value.unit, currency: value.currency,
            approved_value: value.value, review_state: 'approved',
          })),
        ]);
        dto.localReview = {
          ...review,
          metrics: { ...previewMetrics, animate: dto.approvedMetrics.animate || (proposed.length > 0 && review.metrics.animate) },
          metricsPending: proposed.length > 0,
        };
      }
      dto.presentation.privateMedia=draft.media.filter(a=>a.rights_status !== 'rejected' && validAsset(a.asset_ref)).map(a=>({
        role:a.role, ordinal:a.ordinal, alt:a.alt_text, organizationId:a.organization_id,
        url:'/api/platform/archive/campaigns/'+id+'/preview/'+draft.id+'/media/'+a.role+'/'+a.ordinal
      }));
      if (draftOnly) {
        const converted = convertedPreview(id,draft.media,dto.presentation.privateMedia);
        if (converted) dto.convertedPreview = converted;
      }
      return dto;
    });
  }
  async function previewV2(id, requestedRevision, principal, mediaLookup) {
    requireV2Admin(principal);
    return transaction('writer',async c=>{
      const campaign=await queryCampaign(c,id);
      if(!campaign || campaign.status !== 'draft' || campaign.published_revision_id ||
        (requestedRevision && campaign.draft_revision_id !== identifier(requestedRevision))) fail(404,'Not found');
      const draft=await revision(c,id,campaign.draft_revision_id,false);
      if(!draft?.sealed_at || !isVersioned(draft.document)) fail(404,'Not found');
      const {document: design, privateMedia, historical}=loadDraft({principal,storedDocument:draft.document});
      const view=projectPrivateV2({archiveId:campaign.id, revisionId:draft.id, design, media:draft.media,
        approvedMetrics:historicalMetrics(draft.metrics,historical,approvedMetrics),
        decisions:privateMedia, mediaLookup, partners:historical?.partners, donors:historical?.donors});
      if (!mediaLookup) {
        if (historical?.privateReview) {
          const {supportAmounts,displayMetrics}=historical.privateReview;
          view.approvedMetrics=historicalMetrics([],{metrics:displayMetrics},approvedMetrics);
          Object.assign(view.convertedPreview,{
            historicalSupportAmounts:supportAmounts,sharedHistoricalPresentation:true,
            useSharedRewardsShortcut:true,compactHistoricalControls:true,attachCatalogToHero:true,
          });
        }
        return view;
      }
      if (!mediaLookup.assetRef) fail(404,'Not found');
      return mediaLookup.assetRef;
    });
  }
  async function previewMedia(id,rev,role,ordinal, { draftOnly = false } = {}) {
    return transaction('writer',async c=>{
      if(!/^\d{1,5}$/.test(String(ordinal)))fail(404,'Not found');
      if (draftOnly) {
        const campaign = await queryCampaign(c,id);
        if (!campaign || campaign.status !== 'draft' || campaign.published_revision_id ||
          campaign.draft_revision_id !== identifier(rev)) fail(404,'Not found');
        const draft=await revision(c,id,rev,false);
        if (isVersioned(draft?.document)) {
          const view=projectPrivateV2({archiveId:id,revisionId:rev,design:draft.document.document,
            media:draft.media,decisions:draft.document.privateMedia,approvedMetrics:{},partners:draft.document.historical?.partners});
          if (!view.presentation.privateMedia.some(asset => !asset.url.includes('/v2-media/') &&
              asset.role === role && asset.ordinal === Number(ordinal))) fail(404,'Not found');
        }
      }
      const a=await one(c,`SELECT m.asset_ref FROM archive.archived_revision_media m
        JOIN archive.archived_campaign_revisions r ON r.id=m.revision_id
        WHERE r.campaign_id=$1 AND r.id=$2 AND r.sealed_at IS NOT NULL AND m.role=$3 AND m.ordinal=$4 AND m.rights_status<>'rejected'
          AND (NOT (r.document ? 'archiveDocumentFormat') OR m.rights_status='approved')`,
        [identifier(id),identifier(rev),role,ordinal]);
      if(!validAsset(a?.asset_ref))fail(404,'Not found');
      return a.asset_ref;
    });
  }
  async function resolveAlias(host,pathname) {
    if(!['hamonym.com','www.hamonym.com'].includes(host))fail(404,'Not found');
    if(typeof pathname!=='string'||pathname.length>768)fail(400,'Invalid path');
    let normalized;
    try{normalized=decodeURIComponent(pathname).normalize('NFC').replace(/\/+$/,'')+'/';}
    catch{fail(400,'Invalid path');}
    if(!normalized.startsWith('/campaign/')||/[?\\#\u0000-\u001f]/.test(normalized)
      ||normalized.split('/').some(seg=>seg==='.'||seg==='..')||normalized.includes('//'))fail(404,'Not found');
    return transaction('reader',async c=>{
      const result=await one(c,`SELECT c.locale,c.slug FROM archive.archived_campaign_redirects a
        JOIN archive.archived_campaigns c ON c.id=a.campaign_id
        WHERE a.hostname=$1 AND a.normalized_path=$2 AND a.enabled AND c.status='published'`,[host,normalized]);
      if(!result)fail(404,'Not found');
      return {canonical:'/archive/'+result.locale+'/'+encodeURIComponent(result.slug)};
    });
  }
  async function writeChildren(c,campaignId,rev,r) {
    for(const x of r.categories||[]) await c.query('INSERT INTO archive.archived_revision_categories VALUES ($1,$2,$3)',[rev,x.category_key,x.is_primary]);
    for(const x of r.organizations||[]) await c.query('INSERT INTO archive.archived_revision_organizations(revision_id,organization_id,role,display_name_snapshot,provenance,ordinal,approved_link_snapshot) VALUES ($1,$2,$3,$4,$5,$6,$7)',[rev,x.organization_id,x.role,x.display_name_snapshot,x.provenance,x.ordinal,x.approved_link_snapshot]);
    for(const x of r.media||[]) await c.query('INSERT INTO archive.archived_revision_media(revision_id,role,ordinal,source_reference,asset_ref,alt_text,rights_status,organization_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',[rev,x.role,x.ordinal,x.source_reference,x.asset_ref,x.alt_text,x.rights_status,x.organization_id]);
    for(const x of r.metrics||[]) await c.query(`INSERT INTO archive.archived_revision_metrics
      (campaign_id,revision_id,metric_key,unit,currency,source_value,approved_value,source_id,review_state,approved_by,approved_at,approval_note,as_of)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[campaignId,rev,x.metric_key,x.unit,x.currency,x.source_value,x.approved_value,x.source_id,x.review_state,x.approved_by,x.approved_at,x.approval_note,x.as_of]);
  }
  async function newRevision(c,campaign,r,actor,reason) {
    if(!r.title) fail(422,'Title required');
    const n=await one(c,`INSERT INTO archive.archived_campaign_revisions
      (campaign_id,based_on_source_id,revision_no,title,excerpt,story_search_text,starts_on,ends_on,document,seo,editor_id,reason)
      VALUES ($1,$2,(SELECT COALESCE(MAX(revision_no),0)+1 FROM archive.archived_campaign_revisions WHERE campaign_id=$1),$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [campaign.id,r.based_on_source_id,r.title,r.excerpt,(isVersioned(r.document) ? r.story_search_text ?? '' : r.document?.content?.story?.blocks?.map(b=>b.value).join(' ')),r.starts_on,r.ends_on,r.document,r.seo||{},actor,reason]);
    await writeChildren(c,campaign.id,n.id,r);
    await c.query('UPDATE archive.archived_campaign_revisions SET sealed_at=now() WHERE id=$1',[n.id]);
    return n.id;
  }
  async function audit(c,id,r,actor,action,reason,requestId) {
    await c.query('INSERT INTO archive.archived_campaign_audit (campaign_id,revision_id,actor_id,action,reason,request_id) VALUES ($1,$2,$3,$4,$5,$6)',[id,r,actor,action,reason,requestId]);
  }
  function reason(body) {
    const why=clean(body.reason,500);
    if(!why)fail(400,'Reason required');
    return why;
  }
  const draftRow = (c, campaign) => revision(c, campaign.id, campaign.draft_revision_id, false);

  async function readV2Draft(id, principal) {
    requireV2Admin(principal);
    return transaction('writer',async c=>{
      const campaign=await queryCampaign(c,id);
      if(!campaign)fail(404,'Not found');
      const draft=await draftRow(c,campaign);
      if(!draft?.sealed_at)fail(404,'Revision not found');
      if(campaign.status !== 'draft' || campaign.published_revision_id) fail(404,'Not found');
      return {id,title:draft.title,draftRevisionId:draft.id,version:String(campaign.version),
        ...loadDraft({principal,storedDocument:draft.document})};
    });
  }

  async function saveV2Draft(id, body, principal, requestId, key, mediaOnly = false) {
    requireV2Admin(principal);
    if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('/','expected-object');
    const {expectedVersion,baseRevisionId,documentFormatVersion,document:design,reason:editReason,media,historical}=body;
    const keys=mediaOnly ? ['expectedVersion','baseRevisionId','reason','media','historical'] :
      ['expectedVersion','baseRevisionId','documentFormatVersion','document','reason','media','historical'];
    for (const name of Object.keys(body)) {
      if (!keys.includes(name)) {
        invalid('/'+name.replaceAll('~','~0').replaceAll('/','~1'),'unsupported-field');
      }
    }
    if (typeof expectedVersion !== 'string' || !/^[1-9]\d{0,18}$/.test(expectedVersion)) invalid('/expectedVersion','invalid-version');
    if (typeof baseRevisionId !== 'string' || !uuid.test(baseRevisionId)) invalid('/baseRevisionId','invalid-revision-id');
    const stored=mediaOnly ? null : serializeDraft({principal,input:{documentFormatVersion,document:design}});
    const why=reason({reason:editReason});
    const actor=principal.id;
    return transaction('writer',c=>idempotent(c,actor,key,[id,mediaOnly?'media-v2':'save-v2'],body,async()=>{
      const campaign=await queryCampaign(c,id,true);
      if(!campaign)fail(404,'Not found');
      if(campaign.status !== 'draft' || campaign.published_revision_id) fail(409,'Private archive draft required');
      if(String(campaign.version)!==expectedVersion || campaign.draft_revision_id!==baseRevisionId) {
        fail(409,'Archive draft changed');
      }
      const previous=await draftRow(c,campaign);
      if(!previous?.sealed_at)fail(404,'Revision not found');
      const old=loadDraft({principal,storedDocument:previous.document});
      if (mediaOnly && old.archiveDocumentFormat !== 2) fail(409,'Archive V2 draft required');
      if (!mediaOnly && media !== undefined && old.archiveDocumentFormat === 2) fail(409,'Archive V2 already imported');
      const document=stored ?? {...previous.document};
      const existing=old.privateMedia ?? [];
      const facts=historical === undefined ? old.historical : validateHistorical(historical);
      if (facts && old.historical?.donors && !Object.hasOwn(facts, 'donors')) {
        facts.donors = old.historical.donors;
      }
      if (facts) document.historical=facts;
      const submitted=media !== undefined ? validateMediaUpdates(media,campaign.id,document.document,facts?.partners) : [];
      if (mediaOnly && !submitted.length && historical === undefined) invalid('/media','no-preview-updates');
      if (submitted.some(item => item.assetRef) && !verifyPrivateObject) fail(503,'Archive storage verification unavailable');
      const refs=[...new Set(submitted.map(item=>item.assetRef).filter(Boolean))];
      for (let offset=0; offset<refs.length; offset+=8) {
        await Promise.all(refs.slice(offset,offset+8).map(verifyPrivateObject));
      }
      const decisions=mergeMedia(existing,submitted);
      if (decisions.length > 100) invalid('/media','too-many-media-decisions');
      if (decisions.length) document.privateMedia=decisions;
      if (mediaOnly && JSON.stringify(existing) === JSON.stringify(decisions) &&
          JSON.stringify(old.historical) === JSON.stringify(facts)) {
        return {id,draftRevisionId:previous.id,version:String(campaign.version),archiveDocumentFormat:2};
      }
      const rev=await newRevision(c,campaign,{...previous,document},actor,why);
      const next=await one(c,`UPDATE archive.archived_campaigns SET draft_revision_id=$2,
        version=version+1,updated_at=now() WHERE id=$1 RETURNING version`,[id,rev]);
      await audit(c,id,rev,actor,'save',why,requestId);
      return {id,draftRevisionId:rev,version:String(next.version),archiveDocumentFormat:2};
    }));
  }
  async function createV2Draft(body, principal, requestId) {
    requireV2Admin(principal);
    const fields = ['source','locale','title','excerpt','reason','documentFormatVersion','document'];
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).some(field => !fields.includes(field))) invalid('/', 'invalid-create-draft');
    const {source, title, excerpt, documentFormatVersion, document: design} = body;
    if (!source || typeof source !== 'object' || Array.isArray(source) ||
        Object.keys(source).some(field => !['id','originalUrl'].includes(field)) ||
        typeof source.id !== 'string' || !/^[1-9]\d{0,19}$/.test(source.id) ||
        typeof source.originalUrl !== 'string' || source.originalUrl.length > 2048) invalid('/source','invalid-wordpress-source');
    let original, originalName;
    try {
      original = new URL(source.originalUrl);
      originalName = decodeURIComponent(original.pathname.split('/')[2] || '');
    } catch { invalid('/source/originalUrl','invalid-source-url'); }
    if (original.origin !== 'https://hamonym.com' || original.username || original.password ||
        original.search || original.hash || !/^\/campaign\/[^/]+\/?$/.test(original.pathname) ||
        /[/\\\u0000-\u001f]/.test(originalName)) invalid('/source/originalUrl','invalid-source-url');
    if (typeof title !== 'string' || title.length > 250 || !clean(title,250)) invalid('/title','invalid-title');
    if (excerpt != null && (typeof excerpt !== 'string' || excerpt.length > 2000)) invalid('/excerpt','invalid-excerpt');
    const language = locale(body.locale);
    const why = reason(body);
    const stored = serializeDraft({principal, input:{documentFormatVersion,document:design}});
    const host = 'hamonym.com', type = 'wp_posts.campaign';
    let archiveSlug;
    try { archiveSlug = slug(originalName); } catch { archiveSlug = 'wp-' + source.id; }

    return transaction('writer', async c => {
      // Use the same identity and lock as the original pilot importer.
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [['archive',host,type,source.id].join('|')]);
      const existing = await one(c, 'SELECT campaign_id FROM archive.archived_campaign_source_keys WHERE source_host=$1 AND source_type=$2 AND source_id=$3',
        [host,type,source.id]);
      if (existing) {
        const campaign = await queryCampaign(c,existing.campaign_id,true);
        if (!campaign || campaign.status !== 'draft' || campaign.published_revision_id) fail(409,'Existing archive is not a private draft');
        const draft = await draftRow(c,campaign);
        if (!draft?.sealed_at) fail(409,'Existing archive draft requires review');
        return {id:campaign.id,draftRevisionId:draft.id,version:String(campaign.version),
          archiveDocumentFormat:isVersioned(draft.document) ? 2 : 1,status:'draft',created:false};
      }
      const payload = {originalUrl:original.href,language,title:clean(title,250)};
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',
        ['archive-source-url|' + originalName.normalize('NFC')]);
      if (await one(c, "SELECT id FROM archive.archived_campaign_sources WHERE payload->>'originalUrl' IN ($1,$2) LIMIT 1",
        [original.href,original.href.endsWith('/') ? original.href.slice(0,-1) : original.href + '/'])) {
        fail(409,'Archive source URL belongs to a different source key');
      }
      const campaign = await one(c,"INSERT INTO archive.archived_campaigns (locale,slug,status) VALUES ($1,$2,'draft') RETURNING id",
        [language,archiveSlug]);
      const sourceKey = await one(c, 'INSERT INTO archive.archived_campaign_source_keys (campaign_id,source_host,source_type,source_id) VALUES ($1,$2,$3,$4) RETURNING id',
        [campaign.id,host,type,source.id]);
      const snapshot = await one(c, 'INSERT INTO archive.archived_campaign_sources (campaign_id,source_key_id,fingerprint,extractor_version,payload) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [campaign.id,sourceKey.id,fingerprint(payload),'HIST-11:1',payload]);
      const rev = await newRevision(c,campaign,{title:payload.title,excerpt:clean(excerpt,2000),
        based_on_source_id:snapshot.id,document:stored},principal.id,why);
      await c.query('UPDATE archive.archived_campaigns SET draft_revision_id=$2,version=1 WHERE id=$1',[campaign.id,rev]);
      await audit(c,campaign.id,rev,principal.id,'import',why,requestId);
      return {id:campaign.id,draftRevisionId:rev,version:'1',archiveDocumentFormat:2,status:'draft',created:true};
    });
  }
  async function create(body,actor,requestId,key) {
    return transaction('writer',c=>idempotent(c,actor,key,'create',body,async()=>{
      const why=reason(body);
      const campaign=await one(c,'INSERT INTO archive.archived_campaigns (locale,slug) VALUES ($1,$2) RETURNING id',[locale(body.locale),slug(body.slug)]);
      const rev=await newRevision(c,campaign,{title:clean(body.title,250),document:document(body.document)},actor,why);
      await c.query('UPDATE archive.archived_campaigns SET draft_revision_id=$2,version=1 WHERE id=$1',[campaign.id,rev]);
      await audit(c,campaign.id,rev,actor,'create',why,requestId);
      return {id:campaign.id,draftRevisionId:rev,version:'1'};
    }));
  }
  async function change(id,action,body,actor,requestId,key) {
    return transaction('writer',c=>idempotent(c,actor,key,[id,action],body,async()=>{
      const why=reason(body);
      const campaign=await queryCampaign(c,id,true);
      if(!campaign)fail(404,'Not found');
      if(String(body.expectedVersion)!==String(campaign.version))fail(409,'Archive version changed');
      const current=await revision(c,id,campaign.draft_revision_id,false);
      if(isVersioned(current?.document) && !['hide','feature'].includes(action)) fail(409,'Archive V2 requires its private draft API');
      let draft=campaign.draft_revision_id, pub=campaign.published_revision_id, state=campaign.status, featured=campaign.featured_rank;
      let auditAction='save';
      if(action==='publish') {
        if(body.revisionId!==draft)fail(409,'Only current draft may be published');
        const r=await revision(c,id,draft,false);
        if(isVersioned(r?.document))fail(409,'Archive V2 publication is disabled');
        if(!r?.sealed_at || !document(r.document).content.story.blocks.some(b=>b.value))fail(422,'Draft has no approved editorial content');
        if(r.media.some(a=>a.rights_status==='pending'||a.rights_status==='approved'&&!validAsset(a.asset_ref))
          ||r.metrics.some(m=>m.review_state==='pending'))fail(422,'Resolve media or metric review first');
        pub=draft;state='published';auditAction='publish';
      } else if(action==='hide') {
        pub=null;featured=null;state='hidden';auditAction='hide';
      } else if(action==='feature') {
        if(state!=='published'||!(body.rank===null||Number.isInteger(body.rank)&&body.rank>=0&&body.rank<=10000))fail(422,'Invalid featured change');
        featured=body.rank;auditAction='feature';
      } else {
        const r=await revision(c,id,action==='restore'?body.revisionId:draft,false);
        if(!r?.sealed_at)fail(404,'Revision not found');
        if(isVersioned(r.document))fail(409,'Archive V2 restore is disabled');
        if(action==='content'){
          if(body.title!==undefined)r.title=clean(body.title,250);
          if(body.excerpt!==undefined)r.excerpt=clean(body.excerpt);
          if(body.document!==undefined)r.document=document(body.document);
          if(body.seo!==undefined)r.seo={title:clean(body.seo?.title,250),description:clean(body.seo?.description,500)};
          for(const [input,key] of [['startsOn','starts_on'],['endsOn','ends_on']])if(body[input]!==undefined){
            if(body[input]!==null && !/^\d{4}-\d{2}-\d{2}$/.test(body[input]))fail(422,'Invalid archive date');
            r[key]=body[input];
          }
        }
        if(action==='categories'){
          if(!Array.isArray(body.categoryKeys)||body.categoryKeys.length>30||new Set(body.categoryKeys).size!==body.categoryKeys.length
            ||body.categoryKeys.some(k=>!categories.has(k))||body.primaryKey!=null&&!body.categoryKeys.includes(body.primaryKey))fail(422,'Invalid categories');
          r.categories=body.categoryKeys.map(k=>({category_key:k,is_primary:k===body.primaryKey}));
        }
        if(action==='organization'){
          const role=body.role??'organizer';
          if(!['organizer','recipient','partner','sponsor'].includes(role))fail(422,'Invalid organization role');
          const items=body.items??[{organizationId:body.organizationId,organizationName:body.organizationName}];
          if(!Array.isArray(items)||items.length>(role==='organizer'?1:50))fail(422,'Invalid organization list');
          r.organizations=r.organizations.filter(x=>x.role!==role);
          const selected=new Set();
          for(const item of items){
            if(!item||typeof item!=='object')fail(422,'Invalid organization');
            if(item.organizationId===null)continue;
            const name=clean(item.organizationName,200);
            const existing=item.organizationId===undefined&&name
              ? null
              : await one(c,'SELECT id,display_name FROM archive.archived_organizations WHERE id=$1',[identifier(item.organizationId)]);
            const org=existing||(item.organizationId===undefined&&name
              ? await one(c,'INSERT INTO archive.archived_organizations(display_name,evidence) VALUES($1,$2) RETURNING id,display_name',[name,{reason:why}])
              : null);
            if(!org||selected.has(org.id))fail(422,'Invalid or duplicate archive organization');
            selected.add(org.id);
            r.organizations.push({organization_id:org.id,role,display_name_snapshot:org.display_name,approved_link_snapshot:approvedLink(item.approvedLink),provenance:why,ordinal:selected.size-1});
          }
        }
        if(action==='media-links'){
          if(state!=='draft'||pub||!Array.isArray(body.items)||!body.items.length||body.items.length>100)
            fail(422,'Only unpublished draft media can be linked');
          const seen=new Set();
          for(const item of body.items){
            if(!item||typeof item.sourceReference!=='string'||seen.has(item.sourceReference)||
              !validAsset(item.assetRef)||!item.assetRef.startsWith('archive/'+id.toLowerCase()+'/')||
              !['hero','logo','gallery','partner_logo','video'].includes(item.role))
              fail(422,'Invalid archive media link');
            const matches=r.media.filter(media=>media.source_reference===item.sourceReference);
            if(matches.length!==1||matches[0].rights_status!=='pending'||
              (matches[0].asset_ref&&matches[0].asset_ref!==item.assetRef)||
              (matches[0].organization_id&&item.role!=='partner_logo'))
              fail(409,'Media source changed');
            seen.add(item.sourceReference);
            matches[0].role=item.role;
            matches[0].asset_ref=item.assetRef;
          }
          if(new Set(r.media.map(item=>item.role+':'+item.ordinal)).size!==r.media.length)
            fail(409,'Media role and ordinal collide');
        }
        if(action==='media'){
          if(!Array.isArray(body.items)||body.items.length>100)fail(422,'Invalid media');
          r.media=body.items.map((m,i)=>{
            if(!['hero','logo','gallery','video','partner_logo'].includes(m.role)||!['pending','approved','rejected'].includes(m.rightsStatus)
              ||m.rightsStatus==='approved'&&!validAsset(m.assetRef))fail(422,'Invalid media reference');
            if(m.organizationId!=null && (m.role!=='partner_logo' || !r.organizations.some(o=>o.organization_id===m.organizationId && ['partner','sponsor'].includes(o.role))))fail(422,'Invalid media organization');
            return {role:m.role,ordinal:i,organization_id:m.organizationId??null,source_reference:r.media.find(previous=>previous.role===m.role&&previous.ordinal===i)?.source_reference??null,asset_ref:validAsset(m.assetRef)?m.assetRef:null,alt_text:clean(m.alt,200),rights_status:m.rightsStatus};
          });
        }
        if(action==='metric'){
          const m=metric(body), existing=r.metrics.find(x=>x.metric_key===m.metricKey);
          r.metrics=r.metrics.filter(x=>x.metric_key!==m.metricKey);
          r.metrics.push({metric_key:m.metricKey,unit:m.unit,currency:m.currency,source_value:existing?.source_value??null,
            source_id:m.sourceId,approved_value:m.value,review_state:m.reviewState,approved_by:m.reviewState==='approved'?actor:null,
            approved_at:m.reviewState==='approved'?new Date():null,approval_note:why,as_of:null});
          auditAction='metric_review';
        }
        draft=await newRevision(c,campaign,r,actor,why);
      }
      const next=await one(c,`UPDATE archive.archived_campaigns SET draft_revision_id=$2,published_revision_id=$3,
        status=$4,featured_rank=$5,version=version+1,updated_at=now() WHERE id=$1 RETURNING version`,[id,draft,pub,state,featured]);
      await audit(c,id,action==='publish'?pub:draft,actor,auditAction,why,requestId);
      return {id,draftRevisionId:draft,publishedRevisionId:pub,status:state,version:next.version};
    }));
  }
  // Only an explicitly authorized future runner may call this method.
  // No HTTP route exposes it. The standalone pilot runner requires explicit approval.
  async function stagePackage(pkg, actor, requestId, { unpublishedOnly = false } = {}) {
    const { prepare } = require('./importer');
    const p = prepare(pkg), k = p.key;
    return transaction('writer', async c => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [['archive',k.host,k.type,k.id].join('|')]);
      let source = await one(c,'SELECT id,campaign_id FROM archive.archived_campaign_source_keys WHERE source_host=$1 AND source_type=$2 AND source_id=$3',[k.host,k.type,k.id]);
      const existing=Boolean(source);
      let campaign;
      if(existing) {
        campaign=await queryCampaign(c,source.campaign_id,true);
        if(unpublishedOnly && (campaign.status==='published'||campaign.published_revision_id))fail(409,'Pilot cannot touch a published campaign');
        const duplicate=await one(c,'SELECT id FROM archive.archived_campaign_sources WHERE source_key_id=$1 AND fingerprint=$2',[source.id,p.fingerprint]);
        if(duplicate)return {action:'skip',campaignId:campaign.id,sourceId:duplicate.id};
      } else {
        const l=p.payload.language?.toLowerCase().startsWith('en')?'en':'he';
        const original=new URL(p.payload.originalUrl);
        const last=original.pathname.split('/').filter(Boolean).at(-1);
        let key;
        try{key=slug(decodeURIComponent(last));}catch{key='wp-'+k.id;}
        campaign=await one(c,'INSERT INTO archive.archived_campaigns(locale,slug) VALUES($1,$2) RETURNING id',[l,key]);
        source=await one(c,'INSERT INTO archive.archived_campaign_source_keys (campaign_id,source_host,source_type,source_id) VALUES ($1,$2,$3,$4) RETURNING id',[campaign.id,k.host,k.type,k.id]);
      }
      const snapshot=await one(c,'INSERT INTO archive.archived_campaign_sources(campaign_id,source_key_id,fingerprint,extractor_version,payload) VALUES($1,$2,$3,$4,$5) RETURNING id',[campaign.id,source.id,p.fingerprint,'HIST-03B:1',p.payload]);
      if(existing){
        await audit(c,campaign.id,null,actor,'import_source','Imported new source evidence only',requestId);
        return {action:'add_snapshot_preserve_draft',campaignId:campaign.id,sourceId:snapshot.id};
      }
      const draft=await newRevision(c,campaign,{...p.initial,based_on_source_id:snapshot.id},actor,'Initial hidden archive draft');
      await c.query('UPDATE archive.archived_campaigns SET draft_revision_id=$2,version=1 WHERE id=$1',[campaign.id,draft]);
      await audit(c,campaign.id,draft,actor,'import','Initial hidden archive draft',requestId);
      return {action:'create_hidden_draft',campaignId:campaign.id,sourceId:snapshot.id,draftRevisionId:draft};
    });
  }
  return { list, readPublic, readMedia, readAdmin, preview, previewMedia, resolveAlias, create, change, stagePackage, createV2Draft, readV2Draft, saveV2Draft, previewV2 };
}
module.exports = { createArchiveService };
