# PORTAL-ADMIN-02 — הצעת חיבור לשרת הייצור

המימוש המקומי שומר טיוטה בקובץ נפרד בצד השרת. בסביבת הייצור לא נמצא מאגר הגדרות כללי מתאים. טבלת הגדרות הסליקה הקיימת משמשת לנתוני סליקה בלבד.

ה־SQL מציע טבלה אחת של גרסאות בלתי משתנות, עם מפתח משולב של מצב ומספר גרסה. הגרסה החדשה ביותר בכל מצב משמשת כראש. בדיקת Supabase ב־TLS מאומת ובטרנזקציית קריאה בלבד מצאה שטבלת הפורטל טרם קיימת, שתפקידי Supabase הנדרשים קיימים ושמזהה המשתמש ב־`public.users` הוא bigint. בהתאם לטבלאות הבקרה הקיימות, ובפרט הגדרות הסליקה ושעון הסימולציה, `updated_by` הוא מפתח זר ל־`public.users(id)`. מחיקת משתמש שמופיע בהיסטוריה תיחסם, בהתאם לברירת המחדל של המפתחות הזרים הקיימים.

הפונקציה שומרת או מפרסמת תחת נעילת כתיבה טרנזקציונית. היא משווה את ראש הגרסה ואת ראש הטיוטה בפרסום, ומעתיקה לפרסום רק את הטיוטה השמורה. תפקיד השרת מקבל SELECT על הטבלה ו־EXECUTE על הפונקציה, ללא כתיבה ישירה. הגישה ללקוחות anon ו־authenticated נשללה. השרת צריך לאמת Super Admin ולקבל את מזהה המבצע מההזדהות לפני הקריאה לפונקציה. חיבור הנתיב לייצור ואחסון תמונות HERO במנגנון המדיה הקיים עדיין דורשים אישור נפרד.

## פקודות הפעלה לאחר אישור

יש להשתמש בחיבור Supabase המאושר, עם אימות תעודה ושם שרת. יש לטעון את משתני PGHOST, PGPORT, PGDATABASE, PGUSER, PGSSLROOTCERT ואישור ההתחברות מהמקור המאושר.

```powershell
$env:PGSSLMODE = 'verify-full'
psql -X -w -v ON_ERROR_STOP=1 -c "BEGIN READ ONLY; SELECT to_regclass('public.portal_home_revisions'); ROLLBACK;"
psql -X -w -v ON_ERROR_STOP=1 -f docs/migration-proposals/PORTAL_ADMIN_02_SETTINGS.sql
psql -X -w -v ON_ERROR_STOP=1 -c "BEGIN READ ONLY; SELECT has_table_privilege('service_role','public.portal_home_revisions','SELECT'), has_table_privilege('service_role','public.portal_home_revisions','INSERT'), has_function_privilege('service_role','public.write_portal_home_revision(text,bigint,bigint,jsonb,bigint)','EXECUTE'); ROLLBACK;"
```

בבדיקה לפני ההפעלה הטבלה אמורה להיעדר. אחרי ההפעלה תוצאות בדיקת ההרשאות הצפויות הן true, false, true.

הפקת החבילה בודקת את הבחירות מול רשימת הקמפיינים שכבר מורשים לפרסום. המניפסט מפנה לנכסים המאושרים שכבר נמצאים בחבילה. תמונת HERO שהועלתה לטיוטה נשארת באחסון פרטי ודורשת אישור לפני העברה לנכס ציבורי.
