# PixelCraft - Ecommerce Image Processor

A web app for processing product images for ecommerce platforms with automatic background removal, square cropping, and light background replacement.

## Features

- **Multiple Image Upload**: Upload multiple product images at once via drag & drop or file picker
- **Configurable Copies**: Set how many copies per image (1-10)
- **Auto Background Removal**: Uses Google Gemini AI for intelligent background removal
- **Square Cropping**: Automatically crops images to square format (500-1500px)
- **Distinct Light Backgrounds**: Each copy gets a unique light solid color background
- **White Canvas Option**: Replace background with pure white
- **Multiple Formats**: Export as JPEG, PNG, or WEBP
- **Batch Download**: Download all processed images or as ZIP
- **User Accounts**: Sign up/Sign in with Firebase Auth
- **History**: View and manage previous work

## Tech Stack

- **Backend**: Node.js + Express
- **Image Processing**: Sharp
- **File Upload**: Multer
- **AI Background Removal**: Google Gemini API
- **Auth & Database**: Firebase (Auth + Firestore)
- **Frontend**: Vanilla HTML/CSS/JS

## Setup Instructions

### 1. Firebase Project Setup

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Create a new project
3. Enable **Authentication** → **Email/Password** sign-in method
4. Enable **Cloud Firestore** (create database in test mode or with proper rules)
5. Go to **Project Settings** → **Service Accounts**
6. Click **Generate New Private Key**
7. Save the JSON file as `firebase/serviceAccountKey.json` in this project

### 2. Get Firebase Config for Frontend

1. In Firebase Console, go to **Project Settings**
2. Scroll to **Your Apps** → **Web App** (add one if needed)
3. Copy the Firebase config object
4. Update `public/firebase-config.js` with your config values:
   ```javascript
   const firebaseConfig = {
     apiKey: "YOUR_API_KEY",
     authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
     projectId: "YOUR_PROJECT_ID",
     storageBucket: "YOUR_PROJECT_ID.appspot.com",
     messagingSenderId: "YOUR_SENDER_ID",
     appId: "YOUR_APP_ID"
   };
   ```

### 3. Install Dependencies

```bash
npm install
```

### 4. Run the App

```bash
npm start
```

Or double-click `start.bat` on Windows.

Open `http://localhost:3000` in your browser.

## Google Gemini API Key (Optional)

For better background removal, you can add a Google Gemini API key:

1. Get an API key from [Google AI Studio](https://aistudio.google.com/app/apikey)
2. Set it as an environment variable:
   ```bash
   export GOOGLE_API_KEY=your_api_key_here
   ```
3. Restart the server

If no API key is provided, the app will use local background removal (best for solid backgrounds).

## API Endpoints

- `POST /api/signup` - Create new user account
- `POST /api/login` - Sign in with email/password
- `POST /api/logout` - Sign out
- `GET /api/me` - Get current user info
- `GET /api/history` - Get user's processing history
- `DELETE /api/history` - Delete selected history items
- `POST /upload` - Upload and process images (requires auth)
- `GET /download/:filename` - Download single processed image
- `GET /download-all` - Get list of all processed images

## Firestore Data Structure

```
users/{userId}
  - email: string
  - name: string
  - createdAt: timestamp

users/{userId}/history/{historyId}
  - originalName: string
  - copiesCount: number
  - outputSize: number
  - format: string
  - removeBg: boolean
  - whiteCanvas: boolean
  - results: array
  - createdAt: timestamp
```

## Security Notes

- Never commit `firebase/serviceAccountKey.json` to version control
- Add it to `.gitignore`
- The service account key has full admin access to your Firebase project
- In production, set proper Firestore security rules

## License

MIT
