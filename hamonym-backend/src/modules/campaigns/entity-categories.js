// Preserve the existing validation and AI scope independently of discovery.
const { writable: ENTITY_CATEGORIES } = require('./catalog.generated.json');

const ENTITY_CATEGORY_IDS = ENTITY_CATEGORIES.map((c) => c.id);

const VALID_CATEGORY_IDS = new Set(ENTITY_CATEGORY_IDS);

exports.ENTITY_CATEGORIES = ENTITY_CATEGORIES;
exports.ENTITY_CATEGORY_IDS = ENTITY_CATEGORY_IDS;
exports.isValidCategoryId = (id) => VALID_CATEGORY_IDS.has(id);
// "id (label), ..." -- the closed list the AI campaign-creation prompt offers.
exports.categoryPromptList = () => ENTITY_CATEGORIES.map((c) => `${c.id} (${c.label})`).join(', ');
