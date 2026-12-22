import { editLogo, initialPreviewDevice, legacyIntro, mediaAnchor, mediaRadius, openingHeight, OPENING_HEIGHTS, separateLogos } from './hero-options';
import { CampaignHistoryService } from '../preview/campaign-history.service';
import { collapsingHeroFrame } from '../preview/campaign-hero-preview';
import { storyMarkup } from '../public-page/parts/story-node';
import { sanitizeStudioRichHtml } from '../../../../../shared/utils/sanitize-rich-html';
import { blankCampaign, migrateCampaignState, normalizeStoredCampaign } from './campaign-defaults';

describe('BUILDER-UX-02 R1', () => {
  it('chooses the initial preview independently of the document', () => {
    expect([320,390,768,1440].map(initialPreviewDevice)).toEqual(['mobile','mobile','desktop','desktop']);
  });
  it('reads legacy split settings without materializing new fields', () => {
    const hero = Object.freeze({ orgLogo:'old', showOrgLogo:true, splitEnabled:true, height:340 });
    expect(legacyIntro(hero)).toBeTrue();
    expect(legacyIntro({...hero,splitIdentity:'overlay'})).toBeFalse();
    expect(openingHeight(hero)).toBeUndefined();
    expect(mediaRadius(hero)).toBeUndefined();
  });
  it('retains hidden legacy logos and never enables the second logo implicitly', () => {
    const h: any = {splitEnabled:true,orgLogo:'old',showOrgLogo:false};
    separateLogos(h);
    expect(h.contentLogo.visible).toBeFalse();
    expect(h.showOrgLogo).toBeFalse();
    const regular: any = {orgLogo:'org',showOrgLogo:true};
    separateLogos(regular);
    expect(regular.contentLogo.visible).toBeFalse();
    expect(regular.showOrgLogo).toBeTrue();
  });
  it('keeps independent assets, positions and unknown keys through layout changes, JSON reload and undo/redo', () => {
    const doc = blankCampaign();
    const hero = doc['content'].hero;
    Object.assign(hero,{orgLogo:'original',showOrgLogo:true,splitEnabled:true,extra:{keep:true}});
    const history = new CampaignHistoryService();
    const original = JSON.stringify(doc);
    history.snapshot(original);
    editLogo(hero,'media',{logo:'image-A',visible:true,position:'bottom-left'});
    expect(hero.contentLogo.logo).toBe('original');
    editLogo(hero,'content',{logo:'image-B',position:'beside-left',visible:true});
    editLogo(hero,'media',{visible:false});
    expect(hero.contentLogo.visible).toBeTrue();
    hero.splitEnabled = false;
    separateLogos(hero);
    hero.splitEnabled = true;
    const saved = JSON.stringify(doc);
    const undo = history.restore('undo',saved);
    expect(undo).toBe(original);
    const copy = JSON.parse(history.restore('redo',undo!)!);
    normalizeStoredCampaign(copy, {panorama:true, classic:true}, {getItem: () => '1', setItem: () => {}});
    migrateCampaignState(copy);
    expect(copy.content.hero).toEqual(jasmine.objectContaining({
      orgLogo:'image-A',showOrgLogo:false,logoAnchor:'bottom-left',extra:{keep:true},
      contentLogo:{visible:true,logo:'image-B',position:'beside-left'}
    }));
  });
  it('avoids conflicting overlay anchors without replacing saved positions', () => {
    const hero = {contentLogo:{},logoAnchor:'middle-center', mediaType:'video'};
    expect(mediaAnchor(hero,undefined)).toBe('top-right');
    expect(mediaAnchor({...hero,mediaType:'image'},'middle-center')).toBe('top-right');
    expect(hero.logoAnchor).toBe('middle-center');
    expect(mediaAnchor({logoAnchor:'middle-center'},'middle-center')).toBe('middle-center');
  });
  it('preserves the previous geometry without a preset', () => {
    expect(collapsingHeroFrame(0,1440,160,80,true).mediaHeight).toBe(465);
    expect(collapsingHeroFrame(0,1440,160,80,true,false,0,0,true).mediaHeight).toBe(430);
    expect(mediaRadius({mediaRadius:0})).toBe(0);
    expect(mediaRadius({mediaRadius:999})).toBeUndefined();
  });
  for (const height of OPENING_HEIGHTS) {
    it('preserves contraction and compact dimensions at '+height, () => {
      const selected = openingHeight({height,customOpeningHeight:true});
      for (const width of [320,390,1440,1920]) {
        const frame = (offset:number, px?:number) => collapsingHeroFrame(offset,width,180,86,true,false,140,80,false,px);
        const expanded = frame(0,selected);
        expect(expanded.mode).toBe('immersive');
        expect(expanded.mediaHeight).toBeCloseTo(width < 570 ? Math.min(340,Math.max(180,height*.56)) : height);
        expect(frame(20,selected).height).toBeCloseTo(expanded.height-20);
        const end = frame(2000,selected);
        expect(end.mode).toBe('compact');
        expect(end.height).toBe(frame(2000).height);
        expect(end.mediaHeight).toBe(frame(2000).mediaHeight);
      }
    });
  }
  it('leaves plain text and literal entities inside existing markup alone', () => {
    expect(storyMarkup('1 < 2 & 3 > 2')).toBeNull();
    expect(storyMarkup('<p>&lt;b&gt;</p>')).toBe('<p>&lt;b&gt;</p>');
  });
  it('recognizes mixed and encoded markup and retains formatting after sanitization', () => {
    const html = '  lead <p><strong>Bold</strong></p><ul><li><a href="https://example.org">link</a></li></ul>';
    const encode = (s:string) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    for (const value of [html,encode(html),encode(encode(html))]) {
      expect(sanitizeStudioRichHtml(storyMarkup(value)!)).toContain(html.trim());
    }
  });
  it('sanitizes event handlers and unsafe links after decoding', () => {
    const raw = '&lt;p onclick="bad()"&gt;&lt;a href="javascript:bad()"&gt;ok&lt;/a&gt;&lt;script&gt;bad()&lt;/script&gt;&lt;/p&gt;';
    expect(sanitizeStudioRichHtml(storyMarkup(raw)!)).toBe('<p><a>ok</a></p>');
  });
});
