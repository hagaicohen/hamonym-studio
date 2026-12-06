# PORTAL-INTEGRATION-02 — קבצים מיועדים ל־Commit ול־Push

ענף המקור הוא integration/studio-frontend-20261125. יעד ה־Push המוצע הוא origin/integration/studio-frontend-20261125. בדיקת refs מרוחקת בקריאה בלבד לא מצאה עדיין ענף כזה. בעת הבדיקה ענף המקור היה 47 קומיטים מאחורי origin/main. אין לדחוף ל־main. לא נמצאה הגדרת CI לפריסה בענף המקור, וכלל Auto-Deploy הפעיל ב־Render לא אומת מהחשבון. נדרש לאמת אותו וליישר את בסיס האינטגרציה לפני אישור Push. עותק Temp שמשרת את 4200 משמש לקבלה מקומית.

## תיקון התאמת הצבע

- src/app/modules/onboarding/pages/portal-home/portal-campaign-card.component.ts
- src/app/modules/onboarding/pages/portal-home/portal-campaign-card.component.html
- src/app/modules/onboarding/pages/portal-home/portal-home.component.html
- src/app/modules/onboarding/pages/portal-home/portal-settings.service.ts
- src/app/modules/campaigns/pages/campaign-discover/campaign-discover.component.html
- src/app/modules/campaigns/simple-studio/archive-api.service.ts
- tools/hist11a/catalog-server.cjs
- tools/hist11a/portal-store.cjs
- tools/hist11a/catalog-server.test.cjs

## תיעוד והצעת מיגרציה

- docs/HAMONYM_MASTER_PLAN.md
- docs/PORTAL-01/PORTAL_INTEGRATION_01_READINESS_HE.md
- docs/PORTAL-01/PORTAL_INTEGRATION_02_CHANGESET_HE.md
- docs/migration-proposals/PORTAL_ADMIN_02_SETTINGS.sql
- docs/migration-proposals/PORTAL_ADMIN_02_SETTINGS_HE.md

## חלוקת החבילה והחרגות

1. ממשק הפורטל וחיבורי הארכיון הממוקדים לפי דוח PORTAL-INTEGRATION-01 ולפי הרשימה לעיל. קובצי השורש וה־Renderer המשותפים דורשים staging של מקטעי הפורטל בלבד. יש לשמור בנפרד על שינויים של משימות מקבילות.
2. קוד שרת הקטלוג, ההגדרות, כלי ההסרה והבדיקות הממוקדות. נתוני ARCHIVE ונתוני התורמים המקומיים אינם חלק מהחבילה. שרת הקטלוג המקומי תלוי כרגע ב־catalog.json ובקובצי אישור מקומיים. את התלויות האלה יש לספק בסביבת עבודה מורשית ולהפריד מהקומיט. אין להוסיף את tools/hist11a בשלמותה.
3. הצעת המיגרציה, הפקודות והתיעוד כקבוצה נפרדת. המיגרציה אינה חלק מסדר ההרצה האוטומטי.

תמונת ה־HERO שחולצה מחומר ההמחשה נשארת בעותק הקבלה המקומי ומוחרגת מהחבילה עד אישור זכויות. בדיקת העלאת תמונה משתמשת בתמונת בדיקה סינתטית. גם תוצרי build, טיוטות, נתוני קטלוג רגישים, גיבויים, סודות וקבצי עבודה זמניים מוחרגים. סריקת הקבצים המיועדים לקומיט לא מצאה דפוסי אישורים או תמונות מוטמעות. הקטלוג המקומי עולה במצב ריק בהיעדר מלאי ארכיון מורשה, והנתונים והאישורים המקומיים מוחרגים ב־gitignore.

## GIT-CHECKPOINT-01

נשמרו בנפרד שינויי פורטל, ארכיון והצעת המיגרציה, עם staging ממוקד בקובצי הנתיבים ובמארחי Studio. בדיקת קבצים תלת־צדדית מול origin/main זיהתה 15 נתיבים חופפים מתוך 389 נתיבים שהשתנו במעלה הענף. נמצאו שמונה התנגשויות תוכן בשילובי הנתיבים, דף הקמפיין, Simple Studio הציבורי, תיבת התרומה, תצוגת המדדים והקטגוריות, ועוד שני נתיבים עם הוספה משני הצדדים. הבדיקה לא שינתה את היסטוריית Git.

Render API החזיר 401 לקריאת רשימת השירותים. הגדרת הענף המחובר ל־Auto-Deploy לא אומתה דרך החשבון. יעד ה־Push עדיין מותנה באימות זה.

קוד הממיר הגנרי נשמר בקומיט נפרד. קובץ סכמת הקלט וחוזי העיצוב לא נכללו לאחר שבדיקת האישור דרשה הרשאה נפרדת. הרצת הממיר מעותק נקי דורשת את החוזים המקומיים המורשים ואת חומרי המקור המורשים. קובצי המחשה, גיבויים, תוצרי המרה, טיוטות ומדיה לא נכללו.

## בדיקת המיגרציה

ב־PostgreSQL 17 מבודד נבדקו שתי פעולות פרסום מקבילות. הפעולה השנייה המתינה לנעילה ונכשלה כשהגרסה הצפויה כבר לא הייתה תקפה. נבדקו גם דחיית טיוטה ישנה, העתקת המסמך השמור, מפתח זר למבצע הפעולה, הרשאות SELECT ו־EXECUTE של השרת וחסימת כתיבה ישירה. לא הופעלה מיגרציה בשרת מרוחק.

קומפילציית Angular מלאה בתצורת development עברה בעץ העבודה הראשי, עם שלוש אזהרות תבנית מחוץ לפורטל. 13 בדיקות לוגיות עברו. תוצר הקומפילציה מופיע בנתיב dist המוחרג מ־Git.
