const admin = require('firebase-admin');
require('dotenv').config();

// Path to your service account key JSON file
const serviceAccount = require("./serviceAccountKey.json");

if (!process.env.FIREBASE_DATABASE_URL) {
    console.error("ERROR: FIREBASE_DATABASE_URL is not defined in .env file.");
    console.error("Please ensure you have a .env file with the database URL.");
    process.exit(1);
}

admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    databaseURL: process.env.FIREBASE_DATABASE_URL
});

const db = admin.database();
const ref = db.ref("notification_triggers");

console.log("Notification server started. Listening for triggers...");

// Listen for new children in the notification_triggers node
ref.on("child_added", async (snapshot) => {
    const triggerId = snapshot.key;
    const data = snapshot.val();

    console.log(`Processing trigger: ${triggerId}`);

    const { tokens, notification, data: extraData } = data;

    if (!tokens || tokens.length === 0) {
        console.warn(`No tokens found for trigger ${triggerId}. Skipping.`);
        await snapshot.ref.remove();
        return;
    }

    // FCM HTTP v1 messages:send supports one token at a time.
    // However, admin.messaging().sendEach() handles sending multiple individual messages efficiently.
    const messages = tokens.map(token => ({
        token,
        notification: {
            title: notification.title,
            body: notification.body,
        },
        data: {
            ...extraData,
            // Ensure all values are strings for FCM data payload
            sessionId: String(extraData.sessionId || ''),
            quizTitle: String(extraData.quizTitle || '')
        }
    }));

    try {
        const response = await admin.messaging().sendEach(messages);
        console.log(`${response.successCount} messages were sent successfully`);

        if (response.failureCount > 0) {
            console.error(`${response.failureCount} messages failed`);
            response.responses.forEach((resp, idx) => {
                if (!resp.success) {
                    console.error(`Token ${tokens[idx]} failure:`, resp.error);
                }
            });
        }

        // Remove the trigger from RTDB after processing
        await snapshot.ref.remove();
        console.log(`Trigger ${triggerId} processed and removed.`);

    } catch (error) {
        console.error(`Error processing trigger ${triggerId}:`, error);
    }
});
