## Lessons
- Catalog prices are whole NGN; seed prices were converted as placeholders (USD x1500, EUR x1700) and need real values.
- Paystack reference = order id (ord-<hex>); Paystack refs allow only alnum - . = so never use "_" in new ids.
- Storage backend is picked in src/lib/file-storage.ts (Netlify Blobs now; firebase-storage.ts kept for App Hosting).
- Netlify serves public/ from CDN: server fs reads of public/ need outputFileTracingIncludes in next.config.ts.
