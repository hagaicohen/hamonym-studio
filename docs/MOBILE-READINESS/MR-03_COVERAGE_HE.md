# MR-03 — מטריצת כיסוי וקבלה ידנית

סביבת הקבלה היחידה היא Netlify הראשי לאחר פרסום מאושר. היכולות, הקישורים וההרשאות נבדקו מול התבניות הקיימות ומפרט `HAMONYM_SUPER_ADMIN_MOBILE_V1.html`. העמודות מתארות את מסלולי הבדיקה של כל מסך. הסטטוס הטכני אינו אישור חזותי.

| מסך וקישור לקבלה | רשומות מובייל | פילטרים | Dropdowns | מדדים | פעולות | חלוניות | שימור דסקטופ | סטטוס |
|---|---|---|---|---|---|---|---|---|
| [לוח הבקרה](https://hamonym.netlify.app/platform) | פעילות, פירוט מגמה, תורמים חדשים | תקופה | טווח/חודש | 6 מדדים | קישורים, חריגות, עימוד | תורמים חדשים, פירוט יומי | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [משימות וחריגות](https://hamonym.netlify.app/platform/tasks) | נושא, ארגון, ספירה וטיפול | חיפוש, סוג וארגון | ארגון | סיכום קיים | ניווט לטיפול ועימוד | פרטי משימה | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [קמפיינים](https://hamonym.netlify.app/platform/campaigns) | שם, עמותה, מצב, גיוס; פרטים נוספים | חיפוש גלוי; ארגון, תאריכים, מצב, עמודות ומיון | ארגון ותפריט פעולות | סיכום גיוס קיים | פתיחה, קישור, המלצה, הרשאת עריכה, שכפול, שינוי סטטוס, מחיקה ושחזור לפי הקיים | פרטים ואישורים | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [ארגונים](https://hamonym.netlify.app/platform/organizations) | שם, סטטוס וגיוס | חיפוש, סטטוס, פילטרים נוספים, עמודות | סינון ומיון קיימים | סיכום קיים | ניהול, ייצוא ועימוד | פרטים ותפריט | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [פרטי ארגון](https://hamonym.netlify.app/platform/organizations) | קמפיינים, שגרירים, תרומות, משתמשים, ביקורת | לשוניות הניהול הקיימות | בקרי טפסים לפי הקיים | סקירה ורשימת בדיקה | אישורים, מסמכים, פעולה ונימוק, מעבר לקמפיין | ניהול ופרטי ביקורת | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [משתמשים והרשאות](https://hamonym.netlify.app/platform/users) | שם, אימייל, תפקיד, סטטוס ופעולות | חיפוש, תפקיד, ארגון, סטטוס, מיון ועמודות | תפקיד, ארגון ותפריט | סיכום קיים | הוספה, השבתה, שחזור, הרשאות, איפוס ומחיקה לפי הקיים | פרטים, הוספה ואישורים | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [שותפים וחסויות](https://hamonym.netlify.app/platform/partners) | שותף, שיוך, נראות ופרטים | חיפוש, שבבים, מיון ועמודות | בוררים קיימים לפי לשונית | סיכום קיים | פרטים וניווט קיים | פרטי שותף | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [תורמים](https://hamonym.netlify.app/donors) | תורם, סכום ותאריך; פרטים בהרחבה | שם, אימייל, טלפון, קמפיין, שגריר ועמודות | קמפיין | סיכום קיים | פרטים, ייצוא CSV ועימוד | פרטי תורם | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [שגרירים](https://hamonym.netlify.app/ambassadors) | שגריר, קמפיין, גיוס וסטטוס | חיפוש, קמפיין, סטטוס, מיון ועמודות | קמפיין וסטטוס | סיכום קיים | ייצוא CSV ועימוד | פעולות כפי שמוצגות בהקשר הקיים | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [תרומות ועסקאות](https://hamonym.netlify.app/platform/donations) | תורם, סכום, תאריך, סטטוס ופרטים | חיפוש גלוי; תקופה, ארגון, קמפיין, מצב ועמודות | תקופה, ארגון, קמפיין וסטטוס; בקר שגריר שומר disabled | מדדים קיימים | מיון, פרטי עסקה, עימוד וקבלה לפי זמינות | פרטי עסקה וקבוצות חריגות | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [עמלות וגבייה](https://hamonym.netlify.app/platform/collection-ops) | סקירה, עמותות, חיובים, ניסיונות, תשלומים והיסטוריה | תקופה, מחזור, עמותה וסטטוס לפי לשונית | בוררי תקופה, מחזור והקשר | מדדים וחיווי אין־נתון | אישור, גבייה, התאמות, מעקבים, הורדה והפקת דוח | חיוב, חריגה ואישור ניסיון חוזר | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [הגדרת גבייה](https://hamonym.netlify.app/platform/collection-ops) | מצב הגדרה ושדות | בקרי הטופס הקיימים | בקרי ההגדרה הקיימים | נתוני מוכנות קיימים | שמירת הגדרות ומעבר לאמצעי תשלום הקיימים | הגדרת עמותה | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [דוחות עסקיים](https://hamonym.netlify.app/platform/business-reports) | פירוט כספי לפי ארגון | תקופה ולשוניות | בורר תקופה | סקירה, צמיחה והתחשבנות לפי כיסוי | דוח גבייה ועימוד | פירוט נגיש | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [ניהול הפורטל](https://hamonym.netlify.app/platform/portal) | סקירה, בית, קמפיינים, ארגונים, תוכן, עיצוב והגדרות | חיפוש/סינון לפי האזור, פילטרי קמפיינים בהרחבה | בחירת אזור משותפת ובוררי השדות הקיימים | מדדי ניהול קיימים | שמירה, פרסום, Preview, גרסאות, סדר, נראות ובחירה מרובה | גרסאות, עריכה ומטא־דאטה | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [קטלוג היסטורי](https://hamonym.netlify.app/platform/portal/historical-campaigns) | כרטיסי ארכיון, מידע, מוכנות ופעולות | חיפוש, מצב, קטגוריה ומיון | בוררי קטגוריה ומיון קיימים | מדדי קטלוג | הכנה, תכנון, עריכה, תצוגה, בחירה מרובה ועימוד | עריכת פריט וקבוצה | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [מאפייני ארכיון](https://hamonym.netlify.app/platform/portal/attributes) | רשומות וכלי עריכת מאפיינים | חיפוש, קטגוריה ומיון | בוררים קיימים | סיכום קיים | שיוך ועריכה מרובה | פרטי מאפיינים | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [סקירת מטא־דאטה](https://hamonym.netlify.app/platform/portal/metadata-review) | הצעות וראיות בטור אחד | בחירה מרובה לפי המימוש הקיים | בחירת קטגוריה וארגון | — | אישור, דחייה, חיפוש וטעינה חוזרת | שדות תיקון | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [דגימת תבנית](https://hamonym.netlify.app/platform/portal/template-sample) | כרטיסי דגימה | לפי המצב הקיים | בוררים קיימים לפי מסלול | — | קישור לתצוגה/עריכה לפי הרשאות | הפניה לעורך הקיים | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [הגדרות כלליות](https://hamonym.netlify.app/platform/settings) | קבוצות חיוב, מיסוי ועיצוב | לשוניות | צבע וערכי הגדרה לפי הקיים | מע״מ ותצוגה מקדימה | שמירה במקומות נתמכים, איפוס ומעבר לקטגוריות | טופס מע״מ | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [קטגוריות](https://hamonym.netlify.app/platform/settings/categories) | שם, אייקון, סדר ונראות | חיפוש | — | — | דפדוף וחזרה להגדרות | — | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [הצעות קטגוריה](https://hamonym.netlify.app/platform/category-suggestions) | הצעה, ארגון, סטטוס ופעולות | מצב קיים | בקרי מצב קיימים | — | בדיקה, אישור, דחייה וניסיון חוזר | טופס בדיקה | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [יומן פעילות](https://hamonym.netlify.app/platform/audit) | מועד, פעולה, ישות ופרטים | סוג אירוע, מיון ועימוד | סוג אירוע | — | ייצוא CSV, פרטים ועימוד | פרטי אירוע | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [כלי פיתוח](https://hamonym.netlify.app/platform/developer-tools) | הגדרות במעטפת אחת | בחירת קמפיין לפי הקיים | קמפיין | זמן עסקי קיים | קיבוע/איפוס לפי התהליך הקיים | אישור פעולה | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [כלי פורטל](https://hamonym.netlify.app/platform/tools/portal) | תצוגת כלי מערכת קיימת | לפי הגדרות המסך | לפי ההקשר | — | ניווט קיים | — | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [כניסת מנהל](https://hamonym.netlify.app/admin) | טופס קומפקטי | — | — | — | התחברות והצגת סיסמה | — | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [הקמת ארגון](https://hamonym.netlify.app/organization-registration) | שלבים קיימים עם שדות נמתחים בהקשר הפלטפורמה | לפי השלב | לפי השלב | — | מעברי שלבים, בדיקה ושמירה דרך התהליך הקיים | טפסי ארגון וחיוב | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |
| [תצוגות מקדימות לפורטל](https://hamonym.netlify.app/platform/portal/preview) | מעבר מהמסך הניהולי; תצוגה במנגנון הקיים | — | — | — | בדיקת פתיחה וחזרה; גם preview/campaigns | תצוגה קיימת | מבנה וקשרים נבדקו סטטית; השוואה חזותית פתוחה | ממתין לקבלה ידנית |

### נתיבים תלויי הקשר

- לפרטי ארגון, פתח רשומה במסך ארגונים. להגדרת גבייה, פתח עמותה מתוך גבייה. הנתיבים הישירים הם `/platform/organizations/:id` ו־`/platform/billing-setup/:entityId` ונדרש מזהה קיים עם הרשאה.
- תורמים ושגרירים משתמשים בהקשר הקיים של החשבון והארגון. בדוק אותם עם נתונים זמינים ובהקשר פלטפורמה מורשה. חלונית ״תורמים חדשים״ בדשבורד ורשימות השגרירים בפרטי ארגון נבדקות בנוסף.
- נתיבי הגבייה הישנים `/platform/billing-ops` ו־`/platform/finance` מפנים לגבייה. במצב ארכיון בדוק שמעבר לתצוגה או לעורך וחזרה נשמר. את עיצוב הקנבס והעורך הקיימים יש לקבל במסלול Studio.

### סדר קבלה

1. ב־320px עברו על קמפיינים, תרומות, משתמשים ופורטל, כולל מעבר לפילטרים משניים, שינוי ערך וניקוי. בדקו שדות מלאים, פעולות מחוץ למסך, פרטים, דפדוף וגלילה אנכית.
2. ב־360, 375, 390 ו־414px עברו על כל המסכים. בדקו תאריך ושעה, סכומים, שמות ארוכים, בחירת עמודות, מיון, מדדים, מצבי שגיאה וריק, קישורי פעולות ושימור המיקוד בעת סגירת תפריט.
3. ב־768, 769px ובדסקטופ בדקו את המעבר מרשומות לטבלת המקור, את הכותרת של MR-01, לשוניות והפעולות הקיימות. בפורטל בדקו את סדר הפעולות והניווט; אין צורך לבצע פרסום תוכן, חיוב או שינוי נתונים בקבלה.
4. הפרידו בין שגיאת שירות לבין שגיאת פריסה. HTTP 503 דווח בקטלוג ההיסטורי וממתין לבירור שירות נפרד. בדקו שהודעת השגיאה וניסיון חוזר נשארים נגישים.

### החלטות וגבולות

- הטבלאות והרשומות משתמשות באותן שורות ובאותו מצב מסך. שדות משניים ברשומה נפתחים דרך רכיב פרטים משותף. המיון והבחירה של כותרות הטבלה זמינים בהרחבה במובייל, ובחירת טור ממשיכה לקבוע את השדות שהמסך מציג.
- תפריטי בחירה ארוכים משתמשים ב־dialog תחתון עם סגירה, מניעת גלילת רקע, החזרת מיקוד ובקרת מקלדת קיימת. בורר קצר נשאר ממוקם ליד המפעיל. פילטרים בחלק מהרשימות נפתחים בתוך הסרגל ומחילים בחירה לפי ההתנהגות הקיימת; לחלקן יש חיווי סינון פעיל במקום מונה מספרי.
- אזורי פורטל שלא הודגמו במלואם משתמשים בטפסים, במצבי טיוטה ובפעולות הקיימים. התאמת מעטפת עורך הפרסום נפרדת מהעורך המוקפא שבתוכה.
- נקודת הנסיגה אומתה ב־Netlify API לפני הפרסום: קומיט `bb3f46cfcb355663f59b8d6834eec481d7dbba14`, פריסה `6b1fa8d161b8dda9f458bc06`, במצב ready, מפורסמת ונעולה.

### מגבלה נפרדת — עורך הפורטל המוקפא

מעטפת עורך הפרסום קיבלה התאמת גובה למובייל. סרגל הכלים הפנימי, הקנבס וחלוניות העורך המוטמע לא קיבלו התאמת מובייל במסגרת MR-03. פתיחה וחזרה לעורך נכללות בקבלה הידנית.

### השוואה למפרט לפי משפחות

- **דשבורד ומשימות:** בסיס MR-03A נשמר והפירוט הטבלאי במובייל הפך לרשומות. אזור המשימות משתמש בסוגים ובקישורי הטיפול הקיימים. הכיסוי והסדר החזותי נבדקים ברוחבי הקבלה.
- **קמפיינים, ארגונים, משתמשים ותרומות:** סיכום הרשומה והפעולות גלויים, שאר השדות בהרחבה. העמודות, הייצוא והמיון משתמשים בחיבורים הקיימים ולא בכפתורי הדמה של המפרט. כתובות דוא״ל ארוכות, צירופי מטבע ותאריכים הם מקרי קבלה מרכזיים. בקר השגרירים בתרומות משמר את המצב המושבת הקיים.
- **גבייה ודוחות:** סקירה, מחזור חיוב, היסטוריה, פירוט, חלונות אישור ומצבי כיסוי נתונים אמיתי נשמרים. גרפים או נתונים שלא זמינים במקור הקיים אינם נוצרים מנתוני ההדגמה.
- **פורטל:** ניווט אזורים במובייל משתמש בבורר משותף. כפתורי שמירה, תצוגה מקדימה, פרסום וגרסאות משתמשים בפעולות האמיתיות. מסכי הארכיון והסקירה ממשיכים להציג הודעות שגיאה וניסיון חוזר. דרוש אימות חזותי של התוכן והטפסים בכל אזור, לרבות פעולות בחירה מרובה וכפתורי שינוי סדר.
- **מסכים נלווים:** שותפים, תורמים, שגרירים, קטגוריות, יומן, כניסה והגדרת גבייה משתמשים בדפוסים מתוך המפרט ובמידע קיים. אין עבורם בהמחשה תצוגה מלאה נפרדת. פתיחה וחזרה מ־Preview ומעורכים נבדקות ידנית, כולל הפערים האפשריים בתוך העורך המוקפא.

### רשימת קבצים ששונו

- `src/app/modules/ambassadors/pages/ambassadors-page/ambassadors-page.component.html`
- `src/app/modules/ambassadors/pages/ambassadors-page/ambassadors-page.component.ts`
- `src/app/modules/donors/pages/donors-page/donors-page.component.html`
- `src/app/modules/donors/pages/donors-page/donors-page.component.ts`
- `src/app/modules/onboarding/pages/portal-home/portal-admin-page.component.ts`
- `src/app/modules/onboarding/pages/portal-home/portal-content-admin.component.html`
- `src/app/modules/onboarding/pages/portal-home/portal-content-admin.component.ts`
- `src/app/modules/onboarding/pages/portal-home/portal-content-icon-settings.component.ts`
- `src/app/modules/onboarding/pages/portal-home/portal-home-settings.component.css`
- `src/app/modules/onboarding/pages/portal-home/portal-home-settings.component.html`
- `src/app/modules/onboarding/pages/portal-home/portal-home-settings.component.ts`
- `src/app/modules/onboarding/pages/portal-home/portal-metadata-review.component.css`
- `src/app/modules/onboarding/pages/portal-home/portal-metadata-review.component.ts`
- `src/app/modules/onboarding/pages/portal-home/portal-story-editor.component.ts`
- `src/app/modules/organization-registration/components/step-billing-method/step-billing-method.component.css`
- `src/app/modules/organization-registration/components/step-entity/step-entity.component.css`
- `src/app/modules/organization-registration/components/step-goals/step-goals.component.css`
- `src/app/modules/organization-registration/components/step-payment/step-payment.component.css`
- `src/app/modules/organization-registration/components/step-profile/step-profile.component.css`
- `src/app/modules/organization-registration/components/step-review/step-review.component.css`
- `src/app/modules/organization-registration/pages/organization-registration/organization-registration.component.ts`
- `src/app/modules/platform/components/admin-details-drawer/admin-details-drawer.component.ts`
- `src/app/modules/platform/components/billing-entity-setup/billing-entity-setup.component.css`
- `src/app/modules/platform/components/billing-entity-setup/billing-entity-setup.component.ts`
- `src/app/modules/platform/pages/admin-login-page/admin-login-page.component.css`
- `src/app/modules/platform/pages/platform-billing-setup-page/platform-billing-setup-page.component.ts`
- `src/app/modules/platform/pages/platform-campaigns-page/historical-campaigns.component.css`
- `src/app/modules/platform/pages/platform-campaigns-page/historical-campaigns.component.html`
- `src/app/modules/platform/pages/platform-campaigns-page/historical-campaigns.component.ts`
- `src/app/modules/platform/pages/platform-campaigns-page/platform-campaigns-page.component.css`
- `src/app/modules/platform/pages/platform-campaigns-page/platform-campaigns-page.component.html`
- `src/app/modules/platform/pages/platform-campaigns-page/platform-campaigns-page.component.ts`
- `src/app/modules/platform/pages/platform-cardcom-ops-page/platform-cardcom-ops-page.component.html`
- `src/app/modules/platform/pages/platform-cardcom-ops-page/platform-cardcom-ops-page.component.ts`
- `src/app/modules/platform/pages/platform-category-suggestions-page/platform-category-suggestions-page.component.html`
- `src/app/modules/platform/pages/platform-category-suggestions-page/platform-category-suggestions-page.component.ts`
- `src/app/modules/platform/pages/platform-collection-ops-page/platform-collection-ops-page.component.css`
- `src/app/modules/platform/pages/platform-collection-ops-page/platform-collection-ops-page.component.html`
- `src/app/modules/platform/pages/platform-collection-ops-page/platform-collection-ops-page.component.ts`
- `src/app/modules/platform/pages/platform-dashboard-page/platform-dashboard-page.component.html`
- `src/app/modules/platform/pages/platform-dashboard-page/platform-dashboard-page.component.ts`
- `src/app/modules/platform/pages/platform-general-settings-page/platform-general-settings-page.component.css`
- `src/app/modules/platform/pages/platform-general-settings-page/platform-general-settings-page.component.ts`
- `src/app/modules/platform/pages/platform-organization-detail-page/platform-organization-detail-page.component.html`
- `src/app/modules/platform/pages/platform-organization-detail-page/platform-organization-detail-page.component.ts`
- `src/app/modules/platform/pages/platform-organizations-page/platform-organizations-page.component.html`
- `src/app/modules/platform/pages/platform-organizations-page/platform-organizations-page.component.ts`
- `src/app/modules/platform/pages/platform-partners-page/platform-partners-page.component.html`
- `src/app/modules/platform/pages/platform-partners-page/platform-partners-page.component.ts`
- `src/app/modules/platform/pages/platform-users-page/platform-users-page.component.html`
- `src/app/modules/platform/pages/platform-users-page/platform-users-page.component.ts`
- `src/app/modules/platform/pages/platform-v1-tools/platform-v1-tools.component.html`
- `src/app/modules/platform/pages/platform-v1-tools/platform-v1-tools.component.ts`
- `src/app/modules/platform/styles/admin-mobile.css`
- `src/app/shared/components/admin-mobile/admin-mobile-filters.component.ts`
- `src/app/shared/components/admin-mobile/admin-mobile-record.component.ts`
- `src/app/shared/components/date-range-picker/date-range-picker.component.css`
- `src/app/shared/components/management-pagination/management-pagination.component.ts`
- `src/app/shared/ui/dropdown/dropdown.component.css`
- `src/app/shared/ui/dropdown/dropdown.component.html`
- `src/app/shared/ui/dropdown/dropdown.component.ts`
