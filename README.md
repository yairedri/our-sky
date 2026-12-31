# השמיים שלנו 2027

אתר מטרות לשני אנשים. האתר עצמו יושב ב-GitHub Pages, הנתונים ב-Firebase, וכל אחד מחובר ליומן Google שלו.

## הקמה, פעם אחת

1. **Firebase:** ב-https://console.firebase.google.com יוצרים פרויקט חדש (תוכנית Spark, בלי אמצעי תשלום).
2. **כניסה:** Authentication, Sign-in method, מפעילים Google. בהגדרות של Authentication, תחת Authorized domains, מוסיפים את `<שם-המשתמש>.github.io`.
3. **נתונים:** יוצרים Firestore Database במצב Production. בלשונית Rules מדביקים את `firestore.rules`, עם שתי הכתובות האמיתיות במקום הדוגמאות. את הכתובות האמיתיות לא מעלים ל-GitHub.
4. **חיבור האתר:** Project settings, Your apps, מוסיפים Web app ומעתיקים את הערכים ל-`config.js`.
5. **יומן:** ב-https://console.cloud.google.com, באותו פרויקט, מפעילים את Google Calendar API. במסך ההסכמה (Google Auth Platform, Audience) מוסיפים את שתי הכתובות כ-Test users.
6. **GitHub Pages:** בהגדרות המאגר, Pages, בוחרים Deploy from a branch, ‏main, תיקיית השורש.

## מה כדאי לדעת

- הגישה ליומן תקפה כשעה. כשמוסיפים משימה אחרי שהיא פגה, נפתח חלון קצר של Google.
- במצב Testing, Google מבקשת אישור מחדש אחרי שבעה ימים ומציגה אזהרה שהאפליקציה לא אומתה.
- כל אחד מכניס ליומן רק את המשימות שלו, כשהאתר פתוח אצלו.
