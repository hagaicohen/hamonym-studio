'use strict';

const { invalid } = require('./errors.cjs');
const { isRecord, pointer } = require('./json-value.cjs');
const { validateRichText } = require('./rich-text.cjs');

const oneOf = (...values) => (value, path) => {
  if (!values.includes(value)) invalid(path, 'unsupported-value');
};
const str = (max, pattern) => (value, path) => {
  if (typeof value !== 'string' || value.length > max || (pattern && !pattern.test(value))) {
    invalid(path, 'unsupported-string');
  }
};
const storyLink = (value, path) => {
  str(2048, /^https:\/\/[^\s\\\u0000-\u001f\u007f]+$/iu)(value, path);
  let parsed;
  try { parsed = new URL(value); }
  catch { invalid(path, 'invalid-story-link'); }
  if (!parsed.hostname || parsed.username || parsed.password || parsed.port) invalid(path, 'invalid-story-link');
};
const plain = str(10000, /^[^<>]*$/u);
const id = str(128, /^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
const media = str(150, /^(?:hamonymmedia:[a-z0-9][a-z0-9-]{0,119})?$/);
const color = str(32, /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|transparent|white|black|currentColor)$/i);
const optionalColor = (v,p) => { if (v !== null) color(v,p); };
const font = str(80, /^[\p{L}0-9 _-]+$/u);
const num = (min,max) => (value,path) => {
  if (typeof value !== 'number' || value < min || value > max) invalid(path,'unsupported-number');
};
const bool = (value,path) => {
  if (typeof value !== 'boolean') invalid(path,'expected-boolean');
};
const off = oneOf(false);
const align = oneOf('right','left','center','start','end','justify');
const anchor = str(32,/^(?:top|middle|bottom)-(?:left|center|right)$/);
const word = str(64,/^[a-z][a-z0-9-]*$/);
const array = (check,limit) => (value,path) => {
  if (!Array.isArray(value) || value.length > limit) invalid(path,'invalid-array');
  value.forEach((entry,i) => check(entry,pointer(path,i)));
};
const group = (keys,check) => Object.fromEntries(keys.split(' ').map(key => [key,check]));
function fields(spec, required = []) {
  return (value,path) => {
    if (!isRecord(value)) invalid(path,'expected-object');
    for (const key of required) if (!Object.hasOwn(value,key)) invalid(pointer(path,key),'required-field');
    for (const [key,v] of Object.entries(value)) {
      const p=pointer(path,key);
      if (!Object.hasOwn(spec,key)) invalid(p,'unsupported-field');
      spec[key](v,p);
    }
  };
}
const devices = (check) => fields({desktop:check,mobile:check});
const anchorPosition = str(48,/^(?:(?:left|right|center|top|bottom)(?: (?:left|right|center|top|bottom))?|\d{1,3}% \d{1,3}%)$/);
const titleFields = {
  ...group('title subtitle description tag',plain),
  ...group('titleColor subtitleColor descriptionColor textColor',color),
  ...group('titleFontSize subtitleFontSize descriptionFontSize titleWeight subtitleWeight descriptionWeight',num(0,1000)),
  ...group('titleLetterSpacing subtitleLetterSpacing descriptionLetterSpacing',num(-20,100)),
  ...group('titleEffect subtitleEffect descriptionEffect',word),
  ...group('textAlign titleAlign subtitleAlign descriptionAlign',align),
};
const donationAppearance = {
  amountStyle:oneOf('default','soft'),
  rewardsPlacement:oneOf('default','integrated'),
  accentColor:str(7,/^#[0-9a-f]{6}$/i),
};
const stageSpecs = {
  donatePresentation:fields({...donationAppearance,desktop:fields(donationAppearance),mobile:fields(donationAppearance)}),
  hero:fields({
    ...titleFields,...group('image video videoPoster orgLogo',media),slides:array(media,50),
    mediaType:oneOf('image','video'),position:anchorPosition,
    splitEnabled:bool,splitRatio:oneOf('two-one','60-40','equal'),
    ...group('height logoWidth logoWidthMobile logoRadius logoBorderWidth',num(0,2000)),
    ...group('showOrgLogo showText showTextMobile logoResponsive logoBelowText',bool),
    ...group('logoAnchor textAnchor mobileTextAnchor',anchor),
    ...group('logoShape logoBorderStyle',word),logoBorderColor:color,subtitleWrap:oneOf('nowrap','auto'),
  }),
  title:fields({...titleFields,showSubtitleMobile:bool}),
  header:fields({logo:plain,logoImage:media,menuItems:plain,mode:oneOf('menu','action','both'),
    desktopNavStyle:oneOf('links','hamburger','pills'),bg:color,textColor:color,fontSize:num(0,100),
    height:num(0,300),brandWidth:num(0,500),navGap:num(0,150),navFontSize:num(0,100),desktopMenuAlign:align}),
  campaignInfo:fields({...group('manager role location category subcategory categoryIcon',plain),photo:media,
    layout:word,desktopAlign:align,...group('showManager showLocation showCategory',bool),showCountdown:off}),
  footer:fields({...group('title subtitle brandText footerRightTitle footerRightSubtitle footerRightBody',plain),
    ...group('showTopBar showBottomBar barIcons showBrand showLogo showNavigation',bool),
    ...group('showSocial showNewsletter showContact',off),
    ...group('bg textColor accent barBg barColor barLabelColor barIconColor',color)}),
};
const statsVisibility = group('showRaised showGoal showProgress showDonors showDays',bool);
const statsDesign = fields({
  meter:oneOf('horizontal','circular','none'),meterPosition:oneOf('above','below','side'),
  percentPosition:oneOf('meter','metric','hidden'),metricLayout:oneOf('horizontal','vertical'),
  metricOrder:oneOf('donors-days-percent','donors-percent-days','days-donors-percent','days-percent-donors',
    'percent-donors-days','percent-days-donors'),icons:bool,iconPosition:oneOf('before','above','after'),
  ...group('tiles animated borderEnabled bold shadow glass',bool),align:align,
  ...group('padding gap meterSize amountSize metricSize tileRadius radius borderWidth',num(0,1000)),
  opacity:num(0,100),...group('bg accent text tileBg tileText border',optionalColor),
  visibility:fields(statsVisibility),
});
const statsPresetSelection = oneOf('classic','dashboard','icons','text','ringTiles','cleanIcons','vertical','topBar','custom');
stageSpecs.stats=fields({...statsVisibility,
  ...group('desktopAppearance mobileAppearance',oneOf('classic','animated','meter')),
  ...group('desktopAnimate mobileAnimate',bool),
  presentation:fields({shared:statsDesign,desktop:statsDesign,mobile:statsDesign}),
  presetSelections:fields({shared:statsPresetSelection,desktop:statsPresetSelection,mobile:statsPresetSelection}),
});
const displaySections = 'header hero title stats story sponsors share campaignInfo nav footer';
const businessSections = 'donate donationBox rewards ambassadors races donors updates comments';
const allSections = (displaySections + ' ' + businessSections).split(' ');
const visibility = fields({...group(displaySections,bool),...group(businessSections,off)});
const deviceVisibility = fields(group(allSections.join(' '),oneOf('both','desktop','mobile','none')));
const sectionOrder = devices(array(oneOf(...allSections),allSections.length));
stageSpecs.nav = fields({items:plain,mobileStyle:word,sticky:bool,
  ...group('bg color activeColor borderColor',color),
  radius:num(0,100),fontSize:num(0,100),
  placement:fields(group(allSections.join(' '),oneOf('page','menu','both','none','hidden'))),
});
stageSpecs.share = fields({text:plain,message:plain,mode:word,iconColorMode:word,
  ...group('showWhatsApp showFacebook showTelegram showCopy showNative',bool),
  ...group('bg color border',color),radius:num(0,100),iconSize:num(0,100),
});
const storyStyle = devices(fields({
  ...group('margin',num(-100,160)),...group('padding fontSize height borderWidth borderRadius',num(0,1000)),
  lineHeight:num(0,10),imageVerticalPosition:num(0,100),align,
  ...group('background color borderColor',color),
  equalHeight:oneOf('yes','no'),dividerWidth:num(5,100),dividerThickness:num(1,20),
}));

function storyBlocks(blocks,path) {
  const ids = new Set();
  function visit(value,p,depth,insideSection = false) {
    if (depth > 8) invalid(p,'story-block-depth');
    if (!Array.isArray(value) || value.length > 500) invalid(p,'invalid-story-blocks');
    value.forEach((block,i) => {
      const q = pointer(p,i);
      if (!isRecord(block)) invalid(q,'invalid-story-block');
      const base = {id,type:word,style:storyStyle};
      const modes = oneOf('continuous','panels','tabs','accordion');
      const sections = (items,k) => {
        if (!Array.isArray(items) || !items.length || items.length > 100) invalid(k,'invalid-story-sections');
        items.forEach((section,index) => {
          const at = pointer(k,index);
          const title = (text,where) => { str(100,/^[^<>]+$/u)(text,where); if (!text.trim()) invalid(where,'empty-section-title'); };
          fields({id,title,blocks:(v,where)=>visit(v,where,depth+1,true)},['id','title','blocks'])(section,at);
          if (ids.has(section.id) || ids.size >= 2000) invalid(pointer(at,'id'),'duplicate-or-excessive-block-id');
          ids.add(section.id);
        });
      };
      if (insideSection && block.type === 'sections') invalid(pointer(q,'type'),'nested-story-sections');
      const variants = {
        text:{value:(v,k)=>{str(20000)(v,k);validateRichText(v,k);},presentation:oneOf('default','badge'),linkUrl:storyLink},
        image:{value:media,imageFit:oneOf('contain','cover','fill')},
        video:{value:media},
        gallery:{images:array(media,100),galleryStyle:oneOf('grid','slideshow','carousel'),slideSeconds:num(0.5,60)},
        sections:{sections,displayMode:modes,mobileDisplayMode:modes},
        divider:{},
        spacer:{height:num(0,1000)},
        container:{children:(v,k)=>visit(v,k,depth+1,insideSection),layout:oneOf('1','2','3',1,2,3),mobileLayout:oneOf('stack','columns')},
      };
      if (typeof block.type !== 'string' || !Object.hasOwn(variants,block.type)) invalid(pointer(q,'type'),'unsupported-block-type');
      const required = {text:['value'],image:['value'],video:['value'],gallery:['images'],container:['children'],sections:['sections','displayMode']};
      fields({...base,...variants[block.type]},['id','type',...(required[block.type] || [])])(block,q);
      if (ids.has(block.id) || ids.size >= 2000) invalid(pointer(q,'id'),'duplicate-or-excessive-block-id');
      ids.add(block.id);
    });
  }
  visit(blocks,path,0);
}
stageSpecs.story=fields({heading:plain,blocks:storyBlocks},['blocks']);
stageSpecs.rewards=fields({
  desktopPosition:oneOf('sidebar','main'),
  items:array(fields({id:word,name:plain,description:plain,amount:num(0,1000000000),image:media},
    ['id','name','description','image']),100),
},['items']);

const documentProfile = fields({
  version:oneOf(1),
  template:oneOf('nature','panorama','slider','donation'),
  theme:fields({...group('primary secondary surface ink',color),font}),
  visible:visibility,
  deviceVisibility,
  sectionOrder,
  management:fields({heroStatsCard:fields({
    ...group('enabled sidebarStyled textIcons bold glass shadow borderEnabled',bool),
    ...group('shape meter',word),preset:oneOf('classic','dashboard','text','icons'),
    textTiles:oneOf('unified','separate'),...group('bg text border accent tileBg tileText',color),
    opacity:num(0,100),radius:num(0,100),borderWidth:num(0,100),
  })}),
  content:fields(stageSpecs,['hero']),
},['version','template','theme','visible','content']);

module.exports = { documentProfile };

