# Q7 Brothers — Back Office Admin Portal

Isolated e-commerce officer console for managing products, inventory, categories, orders, coupons, hero banners, storefront CMS settings, customers, and audit logs.
Communicates **only** with the Backend API (`Q7-brothers-server`) — never contacts the customer storefront directly.

## Deploy on Vercel
1. Import this repository in Vercel as a **separate** project.
2. Deploy (`vercel.json` includes `X-Robots-Tag: noindex, nofollow` and `X-Frame-Options: DENY`).
3. Update `PRODUCTION_API_URL` in `js/config.js` with your live Render backend URL.
