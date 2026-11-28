# WAICI Worker FIX

Paket ini mengganti Worker Hello World dengan backend relay WAICI.

## Yang disediakan
- `GET /health`: harus mengembalikan JSON `ok: true` dan `version: worker-fix-1`.
- `GET /`: teks `WAICI Remote Mirror relay is running`.
- `GET /ws/<room>`: WebSocket relay yang dilindungi secret `ACCESS_TOKEN`.
- Durable Object `MirrorRoom`: meneruskan pesan antar-koneksi dalam room yang sama.

## Deploy (satu kali, butuh Cloudflare Wrangler di lingkungan build)
Worker ini membutuhkan Durable Object. Kode di Dashboard > Edit code saja tidak cukup untuk membuat class Durable Object yang baru; lifecycle class harus didaftarkan lewat Wrangler migration.

### Cara tanpa memasang Node.js di laptop
Gunakan Cloudflare Workers Builds dengan repository GitHub:
1. Upload seluruh isi folder ini ke repository GitHub baru melalui browser.
2. Cloudflare Dashboard > Workers & Pages > Create application > Connect to Git.
3. Pilih repository tersebut.
4. Build/deploy command: `npx wrangler deploy`.
5. Build environment menjalankan Wrangler di cloud; Node.js tidak perlu dipasang di laptop.
6. Setelah Worker dibuat, buka Settings > Variables and Secrets dan tambahkan secret:
   - Name: `ACCESS_TOKEN`
   - Value: token baru yang kamu pilih.
7. Pastikan Durable Object binding `ROOMS` terdaftar dengan class `MirrorRoom`. Konfigurasi Wrangler dalam paket ini mendaftarkan binding dan migration saat deploy.

Jika Worker `waiciwd` sudah ada, hubungkan repository ke Worker tersebut bila opsi dashboard menawarkan existing Worker. Jangan buat Worker kedua tanpa sengaja karena EXE sedang menunjuk ke `waiciwd.fleurpeony23.workers.dev`.

## Tes setelah deploy
Buka:
`https://waiciwd.fleurpeony23.workers.dev/health`

Respons yang benar:
`{"ok":true,"service":"WAICI Remote Mirror relay","version":"worker-fix-1"}`

Jika masih muncul `Hello World`, kode baru belum ter-deploy ke Worker/domain yang benar.

## Secret
Jangan simpan ACCESS_TOKEN di source code, GitHub, atau file ZIP. Tambahkan sebagai Worker Secret di Cloudflare. Token yang pernah dibagikan di chat/screenshot sebaiknya dirotasi.
.
