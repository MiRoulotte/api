# Mi Roulotte API

The backend API for Mi Roulotte, providing endpoints for trips, stages, content, media, and comments.

## 📦 Modules

This project is organized into separate repositories inside the [Mi Roulotte](https://github.com/MiRoulotte) organization:

- **`api`** → Backend API built with [Hono](https://hono.dev/), [Drizzle ORM](https://orm.drizzle.team/), and [Cloudflare Workers](https://workers.cloudflare.com/) (D1, R2, Turnstile) + [Resend](https://resend.com/) for emails.
- **`blog`** → Main public blog built with [Astro](https://astro.build/), displaying trips, stages, stories, and comments.
- **`studio`** → Admin panel built with [Angular](https://angular.dev/) and headless [Tiptap](https://tiptap.dev/) for managing trips, stages, content, media, and comments.

## ✨ Features

- ⚡ REST endpoints with OpenAPI schema for trips, stages, media, and comments
- 🔑 Authentication and authorization with HttpOnly cookies and Web Crypto
- 📧 Transactional emails via [Resend](https://resend.com/)
- ☁️ Runs on [Cloudflare](https://cloudflare.com/) (Workers Free plan, D1, R2, Turnstile)
- 🏗 Modular and typed architecture

## 🚀 Installation

1. Clone the repository:

    ```bash
    git clone https://github.com/MiRoulotte/api.git
    cd api
    ```

2. Install dependencies:

    ```bash
    npm install
    ```

3. Run the development server:

    ```bash
    npm run dev
    ```

4. Open `http://localhost:3010` in your browser.

## 📦 Scripts

- `npm run dev` – Start development server
- `npm run deploy` – Deploy production build to Cloudflare

## 📜 License

![Creative Commons License](https://i.creativecommons.org/l/by-nc-sa/4.0/88x31.png)

[Mi Roulotte](https://miroulotte.es) by Alejandro Diez Bermejo is licensed under a [Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License](http://creativecommons.org/licenses/by-nc-sa/4.0/).
