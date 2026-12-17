Database Sharding dengan Docker (3 Shard) dan Saga Pattern
Deskripsi Proyek
Proyek ini merupakan simulasi Database Sharding menggunakan tiga container PostgreSQL yang dijalankan dengan Docker Compose. Aplikasi menyediakan dashboard untuk memantau data customer, melihat katalog produk, melakukan agregasi data lintas shard, serta mencoba transfer saldo antar-shard menggunakan konsep Saga Pattern.

Dashboard menampilkan status shard1, shard2, dan shard3, total customer, total saldo, rata-rata saldo, latensi respons API, serta respons JSON dari server.
Catatan kelengkapan dokumentasi: README ini disusun berdasarkan kode dashboard HTML dan konfigurasi Docker Compose yang telah diberikan. File backend/API dan init.sql belum disertakan. Karena itu, detail implementasi routing shard, skema tabel, data awal, dan mekanisme kompensasi Saga belum dapat dipastikan dari file yang tersedia.

Teknologi yang Digunakan
- Docker – menjalankan database dalam container.
- Docker Compose – mengelola tiga layanan PostgreSQL.
- PostgreSQL 15 Alpine – image database untuk setiap shard.
- HTML, CSS, dan JavaScript – membangun dashboard dan mengirim request ke API melalui fetch().
Arsitektur
Docker Compose menjalankan tiga container PostgreSQL secara terpisah:
Container	Database	User	Port host	Port container
shard1	appdb	admin	5431	5432
shard2	appdb	admin	5432	5432
shard3	appdb	admin	5433	5432
Ketiga layanan menggunakan image postgres:15-alpine dan memasang file ./init.sql ke direktori inisialisasi PostgreSQL, yaitu /docker-entrypoint-initdb.d/init.sql.

Gambaran sederhana:
                 Dashboard Web
                       |
                 Backend / API
                       |
          +------------+------------+
          |            |            |
       shard1        shard2        shard3
      PostgreSQL    PostgreSQL    PostgreSQL
       :5431          :5432          :5433
Dashboard memanggil API dengan endpoint relatif seperti /customers, /customers/:id, /analytics/summary, /products, dan /transfer. Backend/API yang menangani endpoint tersebut belum termasuk dalam file yang diterima.
Struktur Folder
Contoh struktur folder berdasarkan file yang telah disebutkan:
project-sharding/
├── docker-compose.yml
├── init.sql
├── index.html
└── backend/
    └── ... (kode backend/API, jika ada)
Nama dan susunan file di atas merupakan contoh. Sesuaikan dengan struktur proyek sebenarnya.
Konfigurasi Docker Compose
Konfigurasi layanan yang digunakan:
services:
  shard1:
    image: postgres:15-alpine
    container_name: shard1
    environment:
      POSTGRES_USER: admin
      POSTGRES_PASSWORD: password123
      POSTGRES_DB: appdb
    ports:
      - "5431:5432"
    volumes:
      - ./init.sql:/docker-entrypoint-initdb.d/init.sql

  shard2:
    image: postgres:15-alpine
    container_name: shard2
    environment:
      POSTGRES_USER: admin
      POSTGRES_PASSWORD: password123
      POSTGRES_DB: appdb
    ports:
      - "5432:5432"
    volumes:
      - ./init.sql:/docker-entrypoint-initdb.d/init.sql

  shard3:
    image: postgres:15-alpine
    container_name: shard3
    environment:
      POSTGRES_USER: admin
      POSTGRES_PASSWORD: password123
      POSTGRES_DB: appdb
    ports:
      - "5433:5432"
    volumes:
      - ./init.sql:/docker-entrypoint-initdb.d/init.sql
Keterangan:
- POSTGRES_USER, POSTGRES_PASSWORD, dan POSTGRES_DB menentukan kredensial serta database awal setiap container.
- Port kiri pada bagian ports adalah port di komputer host; port kanan adalah port PostgreSQL di dalam container.
- volumes memasang init.sql sebagai skrip inisialisasi database. Skrip ini dijalankan oleh image PostgreSQL saat direktori data database pertama kali diinisialisasi.
Peringatan: kredensial di atas adalah nilai yang tertulis pada konfigurasi yang diberikan. Untuk penggunaan di luar lingkungan tugas/lokal, jangan menggunakan password contoh ini.
Persiapan
Pastikan perangkat telah memiliki:
1. Docker Desktop atau Docker Engine.
2. Docker Compose (perintah docker compose).
3. File docker-compose.yml.
4. File init.sql pada direktori yang sama dengan docker-compose.yml.
Menjalankan Database
Buka terminal pada direktori proyek, kemudian jalankan:
docker compose up -d
Periksa container:
docker compose ps
Lihat log seluruh layanan:
docker compose logs
Lihat log satu shard, misalnya:
docker logs shard1
Menghentikan container:
docker compose down
Perintah docker compose down menghentikan dan menghapus container serta network yang dibuat Compose. Pada konfigurasi yang diberikan belum ada named volume untuk menyimpan data PostgreSQL secara persisten. Jangan menghapus atau membuat ulang container jika data pengujian masih diperlukan tanpa terlebih dahulu memastikan lokasi penyimpanan datanya.
Fitur Dashboard
Berdasarkan kode HTML/JavaScript dashboard yang diberikan, fitur yang tersedia pada sisi antarmuka adalah:
1. Ringkasan data (Analytics Summary)
Dashboard meminta data ke:
GET /analytics/summary
Jika API mengembalikan HTTP 200, dashboard menampilkan:
- Total customer.
- Total saldo.
- Rata-rata saldo.
- Status agregasi lintas shard.
2. Pencarian satu customer
GET /customers/{id}
Pengguna memasukkan ID customer. Jika berhasil, dashboard menampilkan ID, nama, email, saldo, dan shard yang dilaporkan API.
3. Pengambilan seluruh customer (Scatter-Gather)
GET /customers
Dashboard menampilkan daftar customer dan informasi apakah hasilnya lengkap atau parsial. Respons yang digunakan antarmuka mencakup properti seperti data, total, partial, dan failedShards.
4. Katalog produk (Replikasi)
GET /products
Dashboard menampilkan nama produk, harga, stok, dan properti servedBy dari API. Label replikasi pada dashboard menunjukkan tujuan demonstrasi fitur tersebut; mekanisme replikasi sebenarnya perlu diperiksa pada kode backend dan database.
5. Transfer saldo antar-shard (Saga Pattern)
POST /transfer
Content-Type: application/json
Contoh bentuk body request yang dibangun dashboard:
{
  "fromId": 1,
  "toId": 2,
  "amount": 100000,
  "simulateFail": false
}
Keterangan:
- fromId: ID customer pengirim.
- toId: ID customer penerima.
- amount: nominal transfer.
- simulateFail: mengaktifkan simulasi kegagalan pada shard tujuan jika didukung backend.
Dashboard menampilkan hasil sebagai SAGA SUKSES atau SAGA ROLLED BACK berdasarkan status respons API. Pada kasus gagal, dashboard juga menampilkan alasan dan informasi kompensasi jika properti tersebut dikirim backend.
Pengujian Kegagalan Shard
Untuk menghentikan salah satu container sebagai simulasi shard tidak tersedia:
docker stop shard2
Setelah itu, coba kembali request yang relevan melalui dashboard atau API. Perilaku yang diharapkan harus disesuaikan dengan implementasi backend. Dashboard memiliki dukungan tampilan untuk daftar failedShards dan hasil parsial, tetapi kebijakan toleransi kegagalan sebenarnya berada pada backend.

Menjalankan kembali shard:
docker start shard2
Periksa statusnya:
docker compose ps
Catatan Penting
1. Ketiga database menggunakan nama database, username, dan password yang sama, tetapi berjalan pada container dan port host yang berbeda.
2. Pada jaringan internal Docker Compose, container biasanya saling mengakses menggunakan nama service dan port internal PostgreSQL 5432. Dari komputer host, gunakan port yang dipetakan (5431, 5432, atau 5433).
3. File init.sql harus tersedia agar mount file inisialisasi tidak gagal. Isi file tersebut belum tersedia untuk diperiksa.
4. Konfigurasi Compose yang diberikan hanya mendefinisikan tiga database. Konfigurasi tersebut belum mendefinisikan container backend maupun web server.
5. Dashboard menggunakan endpoint relatif. Agar berfungsi, dashboard perlu diakses melalui origin/server yang menyediakan endpoint API tersebut atau dikonfigurasi dengan alamat API yang sesuai.
6. Rumus label shard pada tabel dashboard ((id % 3) + 1) merupakan perhitungan tampilan di JavaScript. Rumus itu belum cukup untuk membuktikan bahwa backend benar-benar melakukan distribusi data dengan aturan yang sama.
Pengembangan Dokumentasi Selanjutnya
Agar dokumentasi dapat menjelaskan implementasi secara lengkap, tambahkan pemeriksaan terhadap:
- Kode backend/API untuk mengetahui koneksi dan aturan pembagian data ke tiga shard.
- init.sql untuk mengetahui struktur tabel serta data awal.
- Kode transfer untuk menjelaskan tahapan Saga dan aksi kompensasinya.
- Cara menjalankan backend dan menyajikan file dashboard.
Status dokumentasi: dibuat berdasarkan dashboard HTML dan konfigurasi Docker Compose tiga shard yang telah diberikan. Bagian implementasi backend, skema database, dan mekanisme Saga masih menunggu file sumbernya.s