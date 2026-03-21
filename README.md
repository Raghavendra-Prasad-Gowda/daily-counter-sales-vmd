# Daily Sales Counter

A full-stack web application for managing daily sales inventory, tracking stock levels, and calculating profits for a dairy business. Built with React, Node.js, Express, and PostgreSQL (via Supabase).

## 🚀 Features

*   **User Management**: Role-based access control (Admin vs. User/Store Manager).
*   **Product Management**: Create, edit, and archive products with categories and units.
*   **Rate Sheet**: Manage purchase and selling prices for products with effective dates.
*   **Daily Inventory**:
    *   Track stock levels at different times of the day (5 AM, 12 PM, 3 PM).
    *   Record route returns and night stock.
    *   Automatic calculation of total stock, remaining stock, and total cost.
*   **Inventory Locking**: Admins can lock/unlock daily inventory sheets to prevent unauthorized edits.
*   **Reports**: View aggregated inventory data and financial summaries.
*   **Responsive Design**: Modern UI built with Tailwind CSS, accessible on desktop and mobile.

## 🛠️ Tech Stack

### Frontend
*   **React**: UI library for building the interface.
*   **Vite**: Fast build tool and development server.
*   **Tailwind CSS**: Utility-first CSS framework for styling.
*   **Axios**: For making HTTP requests to the backend.
*   **Lucide React**: For beautiful icons.

### Backend
*   **Node.js & Express**: Runtime and web framework for the API.
*   **Prisma**: ORM for database modeling and migrations.
*   **PostgreSQL**: Relational database (hosted on Supabase).
*   **JWT & Bcrypt**: For secure authentication and password hashing.

## 📦 Installation & Setup

### Prerequisites
*   Node.js (v18 or higher)
*   npm (Node Package Manager)
*   PostgreSQL database (local or cloud-hosted like Supabase)

### 1. Clone the Repository
```bash
git clone https://github.com/yourusername/daily-sales-counter.git
cd daily-sales-counter
```

### 2. Backend Setup
Navigate to the server directory:
```bash
cd server
```

Install dependencies:
```bash
npm install
```

Create a `.env` file in the `server` directory with the following variables:
```env
PORT=5001
DATABASE_URL="postgresql://YOUR_DB_USER:YOUR_DB_PASSWORD@localhost:5432/daily_sales_counter?schema=public"
DIRECT_URL="postgresql://YOUR_DB_USER:YOUR_DB_PASSWORD@localhost:5432/daily_sales_counter?schema=public"
JWT_SECRET="YOUR_GENERATED_JWT_SECRET"
CLIENT_URL="http://localhost:5173,https://your-deployed-frontend.vercel.app"
```

Run database migrations:
```bash
npx prisma migrate deploy
```

Seed the database with initial data (Admin user, default products):
```bash
node prisma/seed.js
```

Start the server:
```bash
npm start
```

### 3. Frontend Setup
Open a new terminal and navigate to the client directory:
```bash
cd client
```

Install dependencies:
```bash
npm install
```

Create a `.env` file in the `client` directory:
```env
VITE_API_URL=http://localhost:5001
```

Start the development server:
```bash
npm run dev
```

Visit `http://localhost:5173` in your browser.

## 🚀 Deployment

### Backend (Render)
1.  Connect your GitHub repository to Render.
2.  Select the `server` directory as the Root Directory.
3.  Set the Build Command to: `npm install && npm run build`
4.  Set the Start Command to: `npm run start:prod` (This ensures migrations run every time the app starts).
5.  Add Environment Variables (`DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `CLIENT_URL`).

### Frontend (Vercel)
1.  Connect your GitHub repository to Vercel.
2.  Select the `client` directory as the Root Directory.
3.  Add the following Environment Variable (Settings → Environment Variables):
    - `VITE_API_URL` = `https://your-backend.onrender.com` (your deployed backend URL)
4.  Redeploy after saving the environment variable.

> **Important:** Without `VITE_API_URL`, the app falls back to `http://localhost:5001` and all API calls will fail in production (e.g. "Failed to fetch lock status").

> **Backend CORS:** Also ensure `CLIENT_URL` on the backend includes your Vercel URL:
> `CLIENT_URL=https://your-app.onrender.com,https://your-frontend.vercel.app`

## 🔒 Security
*   **CORS**: Configured to allow requests only from specified origins.
*   **Rate Limiting**: Protects against brute-force attacks and abuse.
*   **Helmet**: Sets secure HTTP headers.
*   **Authentication**: Secure JWT-based auth with password hashing.

## 📝 License
This project is licensed under the ISC License.
