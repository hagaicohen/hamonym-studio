# HAMONYM — מסמך הגדרות מאגר מידע

**טיוטה לאישור · PRIVACY-01-D · 7 בדצמבר 2026**

המסמך נשען על PRIVACY-01-A/C ועל SECURITY-01-A/B. ״אומת״ להלן מציין ממצא בקוד או בתיעוד של עץ הקבלה. נתוני ייצור והגדרות ספקים טעונים אימות. הריכוזים להלן מתארים את מבנה המערכת.

## מטרות, מידע וגישה

| ריכוז מידע | מטרות ומידע שנשמר | מי יכול לגשת לפי הקוד |
|---|---|---|
| חשבונות והרשאות | הזדהות, פרופיל וניהול הרשאות. שמות, דוא״ל, מזהי הזדהות, גיבובי סיסמאות, נתוני אימות ושיוך לארגונים. | המשתמש לפרטיו, בעלי הרשאות ניהול לפי תפקיד, וחשבון השרת לצורך מתן השירות. |
| תרומות, תשלומים וקבלות | ביצוע ותיעוד תרומות, הוראות קבע, קבלות ודיווח. פרטי קשר, סכומים, מזהי עסקה ומסמכים, מזהה מס וכתובת כשנמסרו, והעדפת אנונימיות. | תורם לפי בעלות ואימות דוא״ל בנתיבים הרלוונטיים. בעלי הרשאות ארגון ופלטפורמה לפי שיוך ותפקיד. אנונימיות מתייחסת להצגה הציבורית. |
| ארגונים ושגרירויות | קליטת ארגונים, גביית עמלות וניהול קמפיינים, שגרירים והרשמות. פרטי קשר, מסמכי זיהוי וארגון, פרטי בנק ואסימוני חיוב, תמונות ותוכן שהועלה, ופרטי משתתפים לפי המסלול. | חברי ארגון בהתאם לשיוך, שגריר לצורך ניהול השגרירות שלו, ותפקידי פלטפורמה מורשים. הציבור מקבל נתוני תצוגה בהתאם לפרסום. |
| תפעול ותיעוד | אבטחה, ניטור, דיוור ושחזור עיבוד. יומני פעולות מנהל, מזהי יעד ומבצע, כתובת IP במקומות מתועדים, נתוני משלוח והודעות ספק. | צוותים וחשבונות שירות מורשים לפי המערכת והרשאות התשתית, שטרם אומתו בפועל. |

**נתונים הדורשים תשומת לב:** מסמכי זיהוי, פרטי בנק ומס, היסטוריית תרומות ותשלומים ואסימוני חיוב. במיפוי הקיים לא נמצאו שדות ייעודיים לשמירת מספר כרטיס מלא או CVV במסלולים שנסקרו. תכולת הלוגים וגופי הודעות הספק ההיסטוריים טרם אומתה.

**ספקים לפי הקוד והתיעוד:** Supabase למסד ולאחסון קבצים, Render לשרת, CardCom לסליקה ולמסמכי עסקה. Google להזדהות ומדידה, Resend לדיוור ו־OpenAI לתכונות AI, לפי הפעלה ותצורה. הטמעות YouTube ו־Vimeo מתחברות לספקי הנגנים. קיים ייצוא מס״ב המכיל מידע בנקאי. נדרשים אישור הספקים הפעילים, אזורי העיבוד והאחסון, גישה מצד ספקים, הסכמים ויעדי שיתוף ממשיים.

**השלמות לפני אישור:** לזהות את בעל השליטה והאחראים לכל ריכוז ואת חלוקת האחריות עם הארגונים, לתעד את המערכות והעותקים הפעילים כולל גיבויים וסביבות בדיקה, לקבוע תקופות שימור לפי סוג מידע ולהשלים ספירת נושאי מידע ובעלי הרשאות. ראו [עובדות התפעול והמחיקה](LEGAL_BASELINE_HE.md) ו[נוהל אבטחת מידע](INFORMATION_SECURITY_PROCEDURE_HE.md).

## ממצאים שנמסרו ב־PRIVACY-01-E

- במקורות שנבדקו נמצאו **47 רשומות**, **2 כתובות דוא״ל ייחודיות** ו־**4 רשומות ללא כתובת דוא״ל**. מספר כתובות הדוא״ל הוא מדד חלקי ואינו קובע את מספר האנשים הייחודיים.
- בספירת חשבונות האפליקציה נמצא **חשבון פעיל אחד**, בעל הרשאת **Super Admin**. הספירה אינה כוללת בעלי גישה ישירה למסד, לאחסון או לחשבונות הספקים.
- **Supabase** בחבילה חינמית, באזור סיאול, דרום קוריאה. **Render** בחבילה חינמית, באזור אורגון, ארה״ב.

**לאימות מחדש לפני ההשקה:** היקף המידע, מספר בעלי ההרשאות וסוגי הגישה, רמת האבטחה הנדרשת, מיקום התשתיות ועיבוד והעברת מידע לחו״ל, מדיניות הגיבויים, יכולת השחזור ומשך שימור הלוגים.

## שאילתות ספירה לקריאה בלבד

יש להריץ בסביבת בדיקה או על עותק מאושר. הרצה בייצור דורשת אישור מפורש. השאילתות מיועדות לסכימת הקבלה, מחזירות ספירות בלבד ואינן משנות נתונים.

### חשבונות, זיהוי משוער ונפח רשומות

הספירה מנרמלת דוא״ל ומשתמשת בכתובת החשבון כשיש שיוך מפורש. מספר כתובות הדוא״ל הוא אומדן לזיהויים ייחודיים. כתובת משותפת עשויה לייצג כמה אנשים, ואדם עשוי להשתמש בכמה כתובות. משתתפים, תוכן חופשי, לוגים וזהויות שקיימות אצל ספק בלבד טעונים השלמה נפרדת. אין לחבר את ספירות העמודות. רשומות היסטוריות שנשמרו כלולות.

```sql
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';

WITH account_emails AS (
  SELECT id, NULLIF(LOWER(BTRIM(email)), '') AS address
  FROM users
), records AS (
  SELECT 'account' AS source, address FROM account_emails
  UNION ALL
  SELECT 'donation', COALESCE(u.address, NULLIF(LOWER(BTRIM(d.donor_email)), ''))
  FROM donations d LEFT JOIN account_emails u ON u.id = d.donor_user_id
  UNION ALL
  SELECT 'ambassador', COALESCE(u.address, NULLIF(LOWER(BTRIM(a.email)), ''))
  FROM campaign_ambassadors a LEFT JOIN account_emails u ON u.id = a.user_id
  UNION ALL
  SELECT 'organization_contact', NULLIF(LOWER(BTRIM(e.contact_email)), '')
  FROM entities e
  UNION ALL
  SELECT 'registration_participant', NULL::text FROM registration_participants
)
SELECT CASE WHEN GROUPING(source) = 1 THEN 'all_sources' ELSE source END AS scope,
       COUNT(*) AS records,
       COUNT(DISTINCT address) AS distinct_email_keys,
       COUNT(*) FILTER (WHERE address IS NULL) AS records_without_email_key
FROM records
GROUP BY GROUPING SETS ((source), ())
ORDER BY scope;

ROLLBACK;
```

### חשבונות פעילים בעלי הרשאות במערכת

הספירה ברמת החשבון: חברות בארגון אינה נספרת פעמיים גם אם אותו חשבון משויך למספר ארגונים. קטגוריות ההרשאה עשויות לחפוף. שגרירים נספרים בנפרד כבעלי גישה לרשומה שלהם. יש להשלים בנפרד בעלי גישה אצל ספקים, חשבונות שירות, בעלי גישה ישירה למסד ואנשים בעלי כמה חשבונות.

```sql
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';

WITH access_flags AS (
  SELECT u.id,
         COALESCE(u.is_super_admin, false) AS super_admin,
         COALESCE(CARDINALITY(u.platform_permissions), 0) > 0 AS platform_grant,
         EXISTS (SELECT 1 FROM user_entities ue WHERE ue.user_id = u.id) AS entity_member,
         EXISTS (
           SELECT 1 FROM campaign_ambassadors a
           WHERE a.user_id = u.id AND a.deleted_at IS NULL AND a.status = 'active'
         ) AS active_ambassador
  FROM users u
  WHERE u.is_active AND u.deleted_at IS NULL
)
SELECT COUNT(*) AS active_accounts,
       COUNT(*) FILTER (WHERE super_admin) AS super_admin_accounts,
       COUNT(*) FILTER (WHERE platform_grant AND NOT super_admin) AS delegated_platform_accounts,
       COUNT(*) FILTER (WHERE entity_member) AS accounts_with_entity_membership,
       COUNT(*) FILTER (WHERE super_admin OR platform_grant OR entity_member)
         AS distinct_management_accounts,
       COUNT(*) FILTER (WHERE active_ambassador) AS accounts_with_active_ambassadorship
FROM access_flags;

ROLLBACK;
```
