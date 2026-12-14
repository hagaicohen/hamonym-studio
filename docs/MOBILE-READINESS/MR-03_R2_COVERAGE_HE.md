# MR-03 R2 — תשתית תצוגת מובייל וקבלה

התצוגה הייעודית נבחרת עד 768px. מ־769px יוצג ענף הדסקטופ. שני המצבים משתמשים באותה מעטפת Angular, באותם נתונים ובאותם מטפלי פעולה. השינוי נעשה לפי מפרט HAMONYM_Mobile_Foundation_V2.html.

| מסך וקישור לקבלה | תצוגה במובייל | פילטרים | בוררים | מדדים | פעולות | חלוניות | דסקטופ | סטטוס |
|---|---|---|---|---|---|---|---|---|
| [לוח הבקרה](https://hamonym.netlify.app/platform) | מגמה ותורמים כרשימות ייעודיות, פעילות קומפקטית ושישה מדדים | תקופה | טווח/חודש | 6 מדדים | קישורים, חריגות, עימוד | תורמים חדשים, פירוט יומי | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [משימות וחריגות](https://hamonym.netlify.app/platform/tasks) | כרטיס משימה עם נושא, סטטוס וספירה; אירועים בחלונית | חיפוש, סוג וארגון | ארגון | סיכום קיים | ניווט לטיפול ועימוד | פרטי משימה | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [קמפיינים](https://hamonym.netlify.app/platform/campaigns) | כרטיס עם תמונה, יעד, גיוס, התקדמות ופעולות | חיפוש גלוי; ארגון, תאריכים, מצב, עמודות ומיון | ארגון ותפריט פעולות | סיכום גיוס קיים | פתיחה, קישור, המלצה, הרשאת עריכה, שכפול, שינוי סטטוס, מחיקה ושחזור לפי הקיים | פרטים ואישורים | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [ארגונים](https://hamonym.netlify.app/platform/organizations) | כרטיס ארגון, סטטוס וגיוס; פרטים חלונית | חיפוש, סטטוס, פילטרים נוספים, עמודות | סינון ומיון קיימים | סיכום קיים | ניהול, ייצוא ועימוד | פרטים ותפריט | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [פרטי ארגון](https://hamonym.netlify.app/platform/organizations) | כרטיסים לקמפיינים, שגרירים, תרומות, משתמשים וביקורת | לשוניות הניהול הקיימות | בקרי טפסים לפי הקיים | סקירה ורשימת בדיקה | אישורים, מסמכים, פעולה ונימוק, מעבר לקמפיין | ניהול ופרטי ביקורת | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [משתמשים והרשאות](https://hamonym.netlify.app/platform/users) | כרטיס זהות, תפקיד, סטטוס ופעולות | חיפוש, תפקיד, ארגון, סטטוס, מיון ועמודות | תפקיד, ארגון ותפריט | סיכום קיים | הוספה, השבתה, שחזור, הרשאות, איפוס ומחיקה לפי הקיים | פרטים, הוספה ואישורים | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [שותפים וחסויות](https://hamonym.netlify.app/platform/partners) | כרטיס עסקי; בחירת עמודות בנפרד מהסינון | חיפוש, שבבים, מיון ועמודות | בוררים קיימים לפי לשונית | סיכום קיים | פרטים וניווט קיים | פרטי שותף | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [תורמים](https://hamonym.netlify.app/donors) | כרטיס תורם בהקשר מנהל הפלטפורמה | שם, אימייל, טלפון, קמפיין, שגריר ועמודות | קמפיין | סיכום קיים | פרטים, ייצוא CSV ועימוד | פרטי תורם | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [שגרירים](https://hamonym.netlify.app/ambassadors) | כרטיס שגריר בהקשר מנהל הפלטפורמה | חיפוש, קמפיין, סטטוס, מיון ועמודות | קמפיין וסטטוס | סיכום קיים | ייצוא CSV ועימוד | פעולות כפי שמוצגות בהקשר הקיים | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [תרומות ועסקאות](https://hamonym.netlify.app/platform/donations) | כרטיס עסקה, סכום, תאריך, סטטוס ופרטים | חיפוש גלוי; תקופה, ארגון, קמפיין, מצב ועמודות | תקופה, ארגון, קמפיין וסטטוס; בקר שגריר שומר disabled | מדדים קיימים | מיון, פרטי עסקה, עימוד וקבלה לפי זמינות | פרטי עסקה וקבוצות חריגות | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [עמלות וגבייה](https://hamonym.netlify.app/platform/collection-ops) | כרטיסי גבייה, חיוב, ניסיון, תשלום, היסטוריה ודוח | תקופה, מחזור, עמותה וסטטוס לפי לשונית | בוררי תקופה, מחזור והקשר | מדדים וחיווי אין־נתון | אישור, גבייה, התאמות, מעקבים, הורדה והפקת דוח | חיוב, חריגה ואישור ניסיון חוזר | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [הגדרת גבייה](https://hamonym.netlify.app/platform/collection-ops) | טופס קיים במעטפת המובייל | בקרי הטופס הקיימים | בקרי ההגדרה הקיימים | נתוני מוכנות קיימים | שמירת הגדרות ומעבר לאמצעי תשלום הקיימים | הגדרת עמותה | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [דוחות עסקיים](https://hamonym.netlify.app/platform/business-reports) | כרטיס פירוט כספי לפי ארגון; מדדים קיימים | תקופה ולשוניות | בורר תקופה | סקירה, צמיחה והתחשבנות לפי כיסוי | דוח גבייה ועימוד | פירוט נגיש | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [ניהול הפורטל](https://hamonym.netlify.app/platform/portal) | כרטיסי תוכן ייעודיים, פעולות פרסום וניווט האזורים הקיימים | חיפוש/סינון לפי האזור, פילטרי קמפיינים בהרחבה | בחירת אזור משותפת ובוררי השדות הקיימים | מדדי ניהול קיימים | שמירה, פרסום, Preview, גרסאות, סדר, נראות ובחירה מרובה | גרסאות, עריכה ומטא־דאטה | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [קטלוג היסטורי](https://hamonym.netlify.app/platform/portal/historical-campaigns) | כרטיסים ייעודיים קיימים; חלוניות עריכה נפתחות מלמטה | חיפוש, מצב, קטגוריה ומיון | בוררי קטגוריה ומיון קיימים | מדדי קטלוג | הכנה, תכנון, עריכה, תצוגה, בחירה מרובה ועימוד | עריכת פריט וקבוצה | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [מאפייני ארכיון](https://hamonym.netlify.app/platform/portal/attributes) | כרטיסי ארכיון קיימים וחלוניות מאפיינים | חיפוש, קטגוריה ומיון | בוררים קיימים | סיכום קיים | שיוך ועריכה מרובה | פרטי מאפיינים | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [סקירת מטא־דאטה](https://hamonym.netlify.app/platform/portal/metadata-review) | כרטיסי הצעה וראיות קיימים במעטפת מובייל | בחירה מרובה לפי המימוש הקיים | בחירת קטגוריה וארגון | — | אישור, דחייה, חיפוש וטעינה חוזרת | שדות תיקון | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [דגימת תבנית](https://hamonym.netlify.app/platform/portal/template-sample) | כרטיסי דגימה קיימים וקישור לעורך | לפי המצב הקיים | בוררים קיימים לפי מסלול | — | קישור לתצוגה/עריכה לפי הרשאות | הפניה לעורך הקיים | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [הגדרות כלליות](https://hamonym.netlify.app/platform/settings) | טפסים ולשוניות קיימים במעטפת המובייל | לשוניות | צבע וערכי הגדרה לפי הקיים | מע״מ ותצוגה מקדימה | שמירה במקומות נתמכים, איפוס ומעבר לקטגוריות | טופס מע״מ | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [קטגוריות](https://hamonym.netlify.app/platform/settings/categories) | כרטיסי קטגוריה עם סדר ונראות | חיפוש | — | — | דפדוף וחזרה להגדרות | — | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [הצעות קטגוריה](https://hamonym.netlify.app/platform/category-suggestions) | כרטיס הצעה עם פעולות אישור ודחייה | מצב קיים | בקרי מצב קיימים | — | בדיקה, אישור, דחייה וניסיון חוזר | טופס בדיקה | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [יומן פעילות](https://hamonym.netlify.app/platform/audit) | כרטיס אירוע עם פעולה, תאריך ופרטים | סוג אירוע, מיון ועימוד | סוג אירוע | — | ייצוא CSV, פרטים ועימוד | פרטי אירוע | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [כלי פיתוח](https://hamonym.netlify.app/platform/developer-tools) | טפסים קיימים במעטפת ההגדרות המשותפת | בחירת קמפיין לפי הקיים | קמפיין | זמן עסקי קיים | קיבוע/איפוס לפי התהליך הקיים | אישור פעולה | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [כלי פורטל](https://hamonym.netlify.app/platform/tools/portal) | כלי המערכת הקיימים | לפי הגדרות המסך | לפי ההקשר | — | ניווט קיים | — | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [כניסת מנהל](https://hamonym.netlify.app/admin) | טופס הכניסה הקיים | — | — | — | התחברות והצגת סיסמה | — | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [הקמת ארגון](https://hamonym.netlify.app/organization-registration) | טפסים מותאמים קיימים בהקשר הפלטפורמה | לפי השלב | לפי השלב | — | מעברי שלבים, בדיקה ושמירה דרך התהליך הקיים | טפסי ארגון וחיוב | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |
| [תצוגות מקדימות לפורטל](https://hamonym.netlify.app/platform/portal/preview) | ניווט לתצוגה הקיימת | — | — | — | בדיקת פתיחה וחזרה; גם preview/campaigns | תצוגה קיימת | תבנית קיימת; אימות חזותי פתוח | ממתין לקבלה ידנית |

## התאמה למפרט ופערים

- תבניות המובייל משתמשות בכרטיסים וברשימות ייעודיים, עם ריפוד 12px, רווח 8px וגובה יעד 44px לקונטרולים. בלוח הבקרה נכללים הגרף, בורר התקופה, חריגות, פעילות, גבייה, תורמים ופעולות מהירות. פירוט המגמה ורשימת התורמים מוצגים כרשימות במובייל.
- תצוגות שבהן הטופס, הכרטיסים או הפורטל כבר נבנו כתצוגה רספונסיבית נשענות על הרכיבים הקיימים. במקומות אלה חלק מהפקדים נשארו במקבץ מתקפל או בתוך הטופס, ללא מעבר גורף לחלונית V2. בחירת תקופה ומחזור חיוב משתמשות באותו רכיב קיים ובטווחים הקיימים.
- תמונת HERO ברשימת הקמפיינים מוצגת רק כאשר כתובת התמונה קיימת בנתוני הרשימה. התגובה הנוכחית אינה מספקת אותה ולכן צפוי מציין מקום ניטרלי. אפשר להרחיב בעתיד את תגובת הרשימה, בכפוף לאישור נפרד.
- עורך הפורטל המוקפא שומר על המעטפת החיצונית. הקנבס, סרגל הכלים הפנימי והחלוניות של העורך אינם חלק משינוי התצוגה. HTTP 503 בקטלוג ההיסטורי נשאר בירור שירות נפרד.
- להגדרת גבייה ולפרטי ארגון נדרש מזהה מורשה. הנתיבים הישנים finance ו־billing-ops מפנים למסך הגבייה. תורמים ושגרירים מקבלים את הכרטיסים החדשים בהקשר Super Admin.
- קבלה חזותית לאחר הפרסום, באתר הראשי בלבד. קבוצה ראשונה: לוח הבקרה, קמפיינים ומשתמשים. אחריה יתר המסכים בקבוצות של שלושה. יש לבדוק 320, 360, 375, 390, 414, 768, 769 ודסקטופ, כולל מעבר רוחב בזמן סינון, מיון ועימוד, ערכים ארוכים, אין נתון, כשל בטעינה ומיקוד בחלוניות.
- נקודת הנסיגה אומתה ב־Netlify API לפני הפרסום: פריסה פעילה, מוכנה ונעולה 6b1fba73a1d6b48d3c7125c3, בקומיט a9aa81ca8dbbb9f2464ae7d2917ca127020858c4.

## ראיות בדיקה

- בניית Production בתצורת Netlify עברה על הקוד הסופי.

- ניתוח תבניות Angular בדק 18 תבניות, מצא 28 טבלאות פעילות בענף הדסקטופ ושימור של 652 חיבורי נתונים, ניווט ופעולה.
- בדיקה לוגית אימתה החלפת רוחב והסרת המאזין בסיום חיי העמוד. שבעה מקרי בחירה בדקו שימוש בחלונית במובייל, ברירת מחדל קיימת, דסקטופ, מצב מושבת ודפדפן ללא תמיכה בחלונית.
- בדיקת רווחים ב־Git עברה. קבלה חזותית ופעולות בפועל ממתינות לפרסום מאושר ולקבלה ידנית.

## קובצי הקוד

- src/app/modules/ambassadors/pages/ambassadors-page/ambassadors-page.component.html
- src/app/modules/ambassadors/pages/ambassadors-page/ambassadors-page.component.ts
- src/app/modules/donors/pages/donors-page/donors-page.component.html
- src/app/modules/donors/pages/donors-page/donors-page.component.ts
- src/app/modules/onboarding/pages/portal-home/portal-content-admin.component.html
- src/app/modules/onboarding/pages/portal-home/portal-content-admin.component.ts
- src/app/modules/onboarding/pages/portal-home/portal-home-settings.component.html
- src/app/modules/onboarding/pages/portal-home/portal-home-settings.component.ts
- src/app/modules/onboarding/pages/portal-home/portal-metadata-review.component.html
- src/app/modules/onboarding/pages/portal-home/portal-metadata-review.component.ts
- src/app/modules/platform/components/admin-details-drawer/admin-details-drawer.component.ts
- src/app/modules/platform/components/column-picker/column-picker.component.css
- src/app/modules/platform/pages/platform-billing-setup-page/platform-billing-setup-page.component.html
- src/app/modules/platform/pages/platform-billing-setup-page/platform-billing-setup-page.component.ts
- src/app/modules/platform/pages/platform-campaigns-page/historical-campaigns.component.html
- src/app/modules/platform/pages/platform-campaigns-page/historical-campaigns.component.ts
- src/app/modules/platform/pages/platform-campaigns-page/platform-campaigns-page.component.html
- src/app/modules/platform/pages/platform-campaigns-page/platform-campaigns-page.component.ts
- src/app/modules/platform/pages/platform-cardcom-ops-page/platform-cardcom-ops-page.component.html
- src/app/modules/platform/pages/platform-cardcom-ops-page/platform-cardcom-ops-page.component.ts
- src/app/modules/platform/pages/platform-category-suggestions-page/platform-category-suggestions-page.component.html
- src/app/modules/platform/pages/platform-category-suggestions-page/platform-category-suggestions-page.component.ts
- src/app/modules/platform/pages/platform-collection-ops-page/platform-collection-ops-page.component.html
- src/app/modules/platform/pages/platform-collection-ops-page/platform-collection-ops-page.component.ts
- src/app/modules/platform/pages/platform-dashboard-page/platform-dashboard-page.component.html
- src/app/modules/platform/pages/platform-dashboard-page/platform-dashboard-page.component.ts
- src/app/modules/platform/pages/platform-general-settings-page/platform-general-settings-page.component.html
- src/app/modules/platform/pages/platform-general-settings-page/platform-general-settings-page.component.ts
- src/app/modules/platform/pages/platform-organization-detail-page/platform-organization-detail-page.component.html
- src/app/modules/platform/pages/platform-organization-detail-page/platform-organization-detail-page.component.ts
- src/app/modules/platform/pages/platform-organizations-page/platform-organizations-page.component.html
- src/app/modules/platform/pages/platform-organizations-page/platform-organizations-page.component.ts
- src/app/modules/platform/pages/platform-partners-page/platform-partners-page.component.html
- src/app/modules/platform/pages/platform-partners-page/platform-partners-page.component.ts
- src/app/modules/platform/pages/platform-users-page/platform-users-page.component.html
- src/app/modules/platform/pages/platform-users-page/platform-users-page.component.ts
- src/app/modules/platform/pages/platform-v1-tools/platform-v1-tools.component.html
- src/app/modules/platform/pages/platform-v1-tools/platform-v1-tools.component.ts
- src/app/modules/platform/styles/admin-mobile-foundation.css
- src/app/shared/components/admin-mobile/admin-mobile-presentation.ts
- src/app/shared/components/date-range-picker/date-range-picker.component.css
- src/app/shared/ui/dropdown/dropdown.component.ts
