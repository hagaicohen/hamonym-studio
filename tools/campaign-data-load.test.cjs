'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { before, test } = require('node:test');
const { Subject, filter, finalize, map, of, tap, throwError } = require('rxjs');
const ts = require('typescript');

let DataLoad;
before(async () => {
  const ng = await import('@angular/core');
  const source = fs.readFileSync(path.join(__dirname, '../src/app/shared/ui/data-load.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  }});
  const exports = {};
  vm.runInNewContext(outputText, {exports, require: name => name === '@angular/core' ? ng : require(name)});
  DataLoad = exports.DataLoad;
});

function fixture() {
  let dispose;
  const load = new DataLoad({onDestroy: fn => { dispose = fn; }});
  return {load, dispose};
}

const failure = status => () => throwError(() => ({status}));
const isEmpty = rows => rows.length === 0;

test('initial loading, successful data and successful empty list', () => {
  const {load} = fixture();
  const pending = new Subject();
  load.load('active', () => pending, isEmpty);
  assert.equal(load.state().phase, 'loading');
  pending.next(['a']);
  pending.complete();
  assert.equal(load.state().phase, 'success');
  assert.deepEqual(load.state().value, ['a']);
  load.load('active', () => of([]), isEmpty);
  assert.equal(load.state().phase, 'empty');
  assert.deepEqual(load.state().value, []);
});

test('initial 503 is an error; a manual retry can succeed', () => {
  const {load} = fixture();
  load.load('active', failure(503));
  assert.equal(load.state().phase, 'error');
  assert.equal(load.state().value, undefined);
  load.load('active', () => of(['a']));
  assert.equal(load.state().phase, 'success');
});

test('independent sources continue when another source fails', () => {
  const {load: active} = fixture();
  const {load: archive} = fixture();
  active.load('active', failure(503));
  archive.load('archive', () => of(['published']));
  assert.equal(active.state().phase, 'error');
  assert.deepEqual(archive.state().value, ['published']);
});

test('refresh retains matching successful data and flags the failure', () => {
  const {load} = fixture();
  load.load('active', () => of(['a']));
  const pending = new Subject();
  load.load('active', () => pending);
  assert.equal(load.state().phase, 'refreshing');
  assert.deepEqual(load.state().value, ['a']);
  pending.error({status: 503});
  assert.equal(load.state().phase, 'refresh-error');
  assert.deepEqual(load.state().value, ['a']);
  load.load('active', () => of(['updated']));
  assert.deepEqual(load.state().value, ['updated']);
});

test('filter changes discard stale data and cancel pending loads and retries', () => {
  const {load} = fixture();
  load.load('old-filter', () => of(['old']));
  const refresh = new Subject();
  const retry = new Subject();
  const latest = new Subject();
  load.load('old-filter', () => refresh);
  load.load('old-filter', () => retry);
  assert.equal(refresh.observed, false);
  load.load('new-filter', () => latest);
  assert.equal(retry.observed, false);
  assert.equal(load.state().phase, 'loading');
  assert.equal(load.state().value, undefined);
  latest.next(['new']);
  retry.next(['old-retry']);
  refresh.next(['old-refresh']);
  assert.deepEqual(load.state().value, ['new']);
});

test('401 and 403 clear data and a new role cannot retain another role’s data', () => {
  const {load} = fixture();
  for (const status of [401, 403]) {
    load.load('manager', () => of(['private']));
    load.load('manager', failure(status));
    assert.equal(load.state().phase, 'error');
    assert.equal(load.state().denied, true);
    assert.equal(load.state().value, undefined);
  }
  load.load('manager', () => of(['private']));
  load.load('ambassador', failure(503));
  assert.equal(load.state().phase, 'error');
  assert.equal(load.state().value, undefined);
});

test('leaving a screen cancels the pending request', () => {
  const {load, dispose} = fixture();
  const pending = new Subject();
  load.load('active', () => pending);
  dispose();
  assert.equal(pending.observed, false);
});

function method(file, className, name, bindings) {
  const source = fs.readFileSync(path.join(__dirname, '../src/app/modules', file), 'utf8');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const node = ast.statements.find(item => ts.isClassDeclaration(item) && item.name?.text === className);
  const declaration = node.members.find(item => item.name?.getText(ast) === name);
  const code = declaration.getText(ast).replace(/^private /, '');
  const {outputText} = ts.transpileModule('result = class { ' + code + ' }', {compilerOptions: {target: ts.ScriptTarget.ES2022}});
  const scope = {...bindings};
  vm.runInNewContext(outputText, scope);
  return scope.result.prototype[name];
}

test('the catalog uses one load for filter changes and retry', () => {
  const {load: campaignLoad} = fixture();
  const prior = new Subject();
  const next = new Subject();
  const requests = [];
  const context = {
    status: 'all', category: '', organizer: '', sort: 'newest', page: 1, limit: 12,
    ambassador: false, campaignLoad, loader: {hide() {}},
    api: {discover(query) { requests.push(query.search); return query.search === 'old' ? prior : next; }},
  };
  const catalog = 'campaigns/pages/campaign-discover/campaign-discover.component.ts';
  context.loadCampaigns = method(catalog, 'CampaignDiscoverComponent', 'loadCampaigns', {
    of, map, finalize, isCurrentPortalCampaign: () => true,
  });
  const retry = method(catalog, 'CampaignDiscoverComponent', 'retry', {});
  const params = search => new Map([['search', search]]);
  context.route = {snapshot: {queryParamMap: params('old')}};
  context.loadCampaigns(context.route.snapshot.queryParamMap);
  retry.call(context);
  context.route.snapshot.queryParamMap = params('new');
  context.loadCampaigns(context.route.snapshot.queryParamMap);
  assert.equal(prior.observed, false);
  next.next({campaigns: [{id: 'new'}], total: 1});
  prior.next({campaigns: [{id: 'old'}], total: 1});
  assert.equal(campaignLoad.state().value.campaigns[0].id, 'new');
  assert.deepEqual(requests, ['old', 'old', 'new']);
});

test('home retries only the failed source and does not change the approved archive selection', () => {
  const {load: activeLoad} = fixture();
  const {load: settingsLoad} = fixture();
  let activeRequests = 0, settingsRequests = 0;
  const context = {activeLoad, settingsLoad, isPrivate: false,
    activity: {discover() { return ++activeRequests === 1 ? failure(503)() : of({campaigns: ['active']}); }},
    portal: {publicSettings() { ++settingsRequests; return of({publicArchiveIds: ['published']}); }},
  };
  const home = 'onboarding/pages/portal-home/portal-home.component.ts';
  const loadActive = method(home, 'PortalHomeComponent', 'loadActive', {map, isCurrentPortalCampaign: () => true});
  const loadArchive = method(home, 'PortalHomeComponent', 'loadArchive', {});
  loadActive.call(context);
  loadArchive.call(context, false);
  assert.equal(activeLoad.state().phase, 'error');
  assert.deepEqual(settingsLoad.state().value.publicArchiveIds, ['published']);
  loadActive.call(context);
  assert.deepEqual(activeLoad.state().value, ['active']);
  assert.equal(settingsRequests, 1);
});

test('dashboard keeps its successful source when the other source fails', () => {
  const {load: organizationLoad} = fixture();
  const {load: dashboardLoad} = fixture();
  const entity = {id: 'org'};
  let organizationResponse = failure(503);
  let dashboardResponse = () => of({campaigns: ['campaign']});
  const context = {
    organizationLoad, dashboardLoad,
    currentEntity: {currentEntity: () => entity, setEntity() {}},
    ctx: {active: () => ({context: {id: 'org'}})},
    analyticsRange: {activeRange: () => ({from: '2026-11-01', to: '2026-12-01'})},
    http: {get: () => dashboardResponse()},
    entitiesService: {getEntityById: () => organizationResponse()},
    organizationScope: () => 'org',
    setOrganizationHeading() {}, loader: {hide() {}},
  };
  const file = 'dashboard/pages/dashboard/dashboard.component.ts';
  const { HttpHeaders, HttpParams } = {HttpHeaders: class {}, HttpParams: class {set() {return this;}}};
  const loadOrganization = method(file, 'DashboardComponent', 'loadOrganization', {filter, tap});
  const loadDashboard = method(file, 'DashboardComponent', 'loadDashboard', {
    filter, tap, HttpHeaders, HttpParams, environment: {apiUrl: ''}, localStorage: {getItem: () => 'fixture'},
  });
  loadOrganization.call(context);
  loadDashboard.call(context);
  assert.equal(organizationLoad.state().phase, 'error');
  assert.deepEqual(dashboardLoad.state().value.campaigns, ['campaign']);
  organizationResponse = () => of(entity);
  dashboardResponse = failure(503);
  loadOrganization.call(context);
  loadDashboard.call(context);
  assert.equal(organizationLoad.state().phase, 'success');
  assert.equal(dashboardLoad.state().phase, 'refresh-error');
  assert.deepEqual(dashboardLoad.state().value.campaigns, ['campaign']);
});
