# MindOn ’27 • Kurulum ve işletim

**Başlangıçta canlı gönderim kapalıdır.** Yerel testler sahte saat, SQLite ve sahte ağ kullanır. Gerçek Gmail, OAuth, Telegram, Drive erişimi ve Cloudflare üretim ortamı denenmedi. Hiçbir hesap bağlanmadı. Aşağıdaki yayın ve etkinleştirme adımları yalnızca kurulumu yapmak isteyen yönetici içindir.

## 1. Cloudflare

Node.js 24 ve npm ile arşivi açtığınız klasörde çalışın.

```sh
npm ci
npm run check
npm test
npx wrangler d1 migrations apply mindon27 --local
npx wrangler deploy --dry-run
```

Üretim kurulumuna karar verdiğinizde ücretsiz Workers hesabında şu komutları çalıştırın.

```sh
npx wrangler login
npx wrangler d1 create mindon27
```

Çıktıdaki veritabanı kimliğini wrangler.toml içindeki REPLACE_WITH_D1_ID yerine yazın. İkinci DB tanımı eklemeyin. Worker adı alınmışsa değiştirin. Aşağıdaki komutlar uzak tabloyu kurar ve test modundaki Worker'ı yayımlar.

```sh
npx wrangler d1 migrations apply mindon27 --remote
npx wrangler deploy
```

Dakikalık Cron UTC çalışır. Uygulama zamanı 2026 ve 2027 için İstanbul'a sabit UTC+3 ile çevirir. Bilgisayarın açık kalması gerekmez. Yerelde gerçek sırlarla canlı modu kullanmayın. .dev.vars.example yalnızca örnektir. Gerçek değerleri Git'e, mesaja veya ekran görüntüsüne koymayın.

## 2. Telegram

BotFather üzerinden /newbot ile ayrı bir bot oluşturun. Bota özelden /start gönderin. Webhook kurulmadan önce kimlikleri öğrenmek için PowerShell'de aşağıdakini çalıştırın. Bot anahtarını komut geçmişine yazmayın.

```powershell
$token = Read-Host -MaskInput
(Invoke-RestMethod "https://api.telegram.org/bot$token/getUpdates").result.message | Select-Object from,chat
Remove-Variable token
```

config.example.json dosyasını config.private.json adıyla kopyalayın. BOT_TOKEN alanına anahtarı, OWNER alanına kendi from.id değerinizi ve CHAT alanına özel chat.id değerinizi metin olarak yazın. İkisi aynı pozitif sayı olmalıdır. CONTACT alanına kaynak yöneticilerinin ulaşabileceği kurumsal iletişim adresi yazın. Webhook sırrını kurulum aracı üretecek.

## 3. Kişisel Gmail

Google Cloud projesinde Gmail API'yi açın. Google Auth Platform'da dış kullanıcı için uygulama bilgilerini girin. Test kullanıcısı olarak kendi Gmail hesabınızı tanımlayın. Yalnızca [gmail.send](https://developers.google.com/workspace/gmail/api/auth/scopes) seçin. Yeni bir Masaüstü uygulaması OAuth istemcisi oluşturun. İndirilen JSON'u client_secret.private.json olarak kaydedip aşağıdakini çalıştırın.

```sh
npm run oauth
```

Gösterilen Google bağlantısını aynı bilgisayarda açın. İzin ekranında yalnızca gönderim bulunduğunu kontrol edin. Yerel 127.0.0.1 dönüşü, state ve PKCE kullanılır. Sonuç oauth.private.json dosyasına yazılır. Hesap erişimi kesilirse yeniden yetkilendirme gerekir. Google'ın harici test modunda yenileme anahtarı [yedi günle sınırlı olabilir](https://developers.google.com/identity/protocols/oauth2#expiration). Uzun süreli kullanım için Google'ın uygulama durumu ve doğrulama koşullarını hesabınızda inceleyin. Ücretli katmana geçmeyin.

## 4. Ortak metin ve Drive

template.ts, V3 metnini iki yer tutucuyla içerir. Gerçek imzayı setup.mjs verdiğiniz özgün V3 dosyasından yalnızca özel ayarlara alır. İmzadaki kişilerin ve okulun bu iletişim bilgilerinin paylaşımını onayladığını kontrol edin. Drive dosyasını yalnız görüntülemeye açın. DRIVE_URL alanına https://drive.google.com/file/d/DOSYA_KIMLIGI/view biçimindeki adresi girin. Oturumu kapalı gizli pencerede doğru dosyanın açıldığını kontrol ettikten sonra aynı adresi VERIFIED_URL alanına kopyalayın. Erişim değişirse bu alanı temizleyip gönderimi durdurun. Bot Drive'a erişmez.

## 5. Keşif ve iletişim uygunluğu

Wikidata'nın [sorgu hizmeti](https://query.wikidata.org/) Türkiye ve şirket türlerine göre otomatik aday toplar. İsteğe bağlı FEED, izinli bir etkinlik sponsor veya teknopark dizininin HTTPS JSON adresidir. Biçim örneği `[{"name":"Örnek Yazılım","site":"https://example.org"}]`. İlk 20 kayıt işlenir. Dizin kullanılmıyorsa FEED boş kalır. Kaynakların kullanım şartlarını kontrol edin. Ülke çapında tarama yapılır. Belirli her il veya sektörü kapsama garantisi yoktur.

Şirket başına ön onay, kanıt ve süre kaydı aranmaz. sites boş bırakılabilir. Bot kayıtlı adayın aynı alan adındaki HTTPS kaynağını veya keşfedilen şirket sitesini kontrol eder. İsteğe bağlı site ayarı örneği `{"name":"Örnek Yazılım","domain":"example.org","url":"https://example.org/iletisim","crawl":true,"sme":true}`. crawl false taramayı kapatır. Önceki sürümde açıkça dışlanan kayıtlar korunur. Sitede bir adresin yer alması tek başına iletişim izni anlamına gelmez. Canlı kullanım öncesi davetin niteliğini, alıcı türünü ve varsa İYS yükümlülüklerini kontrol edin. Uygulama İYS sorgusu yapmaz. [Ticaret Bakanlığı](https://www.ticaret.gov.tr/ic-ticaret/ticari-elektronik-iletiler/genel-bilgiler)

- Bot resmî sitelerdeki adresleri kontrol eder. robots.txt üzerinde kısıtlama gördüğünde siteyi ihtiyaten atlar. Yönlendirmeleri izlemez. 192 KB üzerindeki, JavaScript ile oluşturulan veya farklı alan adı kullanan sayfalardan adres kaçırabilir. MX kontrolü posta kutusunun çalıştığını garanti etmez. Yalnız rol adresleri kullanılır. Benzer unvanlar elenebilir.

## 6. Ayarları yükleme ve açma

PowerShell'de ilk komutta V3 dosyasının yolunu kullanın. Son komutta kendi Worker URL'nizi yazın.

```powershell
node setup.mjs "$env:USERPROFILE\Downloads\MindOn_Sade_V3.txt"
npx wrangler secret bulk secrets.private.json
node setup.mjs webhook https://WORKER.HESAP.workers.dev
```

Botta /durum ile test modunu doğrulayın. setup.mjs mevcut özel çıktının üzerine yazmaz. Yeniden kurarken eski özel çıktıyı güvenli bir yere taşıyın. Ayarları yeniden üretmek LIVE değerini kapatır ve webhook sırrını değiştirir. Bu yüzden üç komutu birlikte tekrarlayın. Site ayarları 4.500 baytlık parçalara bölünür. Özel dosyaları paylaşmayın.

**Gerçek gönderimi yalnız tüm kontroller tamamlanınca açın.** Aşağıdaki komutun istemine true yazın. Sonrasında Telegram onayı beklenmez. Kapatmak için aynı komuta false girin.

```sh
npx wrangler secret put LIVE
```

## İşletim

- /durum çalışma modunu gösterir. /liste hazırlanan günü, /liste 2027-02-01 belirli günü, /liste aday 1 keşfedilmiş ve gönderime alınmamış adayların ilk sayfasını gösterir.
- /metin ile metni alın. /metin ardından tam yeni metni gönderin. {{drive_url}} ve {{signature}} birer kez kalmalıdır. Gönderim penceresinde düzenleme kapalıdır.
- /cikar 12 bekleyen kaydı çıkarır. /engelle example.org kalıcı engel ekler. Numara, e-posta ya da unvan da verilebilir. Alan adı en güvenilir seçimdir. Gelen retleri Gmail'de okuyup elle engelleyin.
- /durdur yeni işleri duraklatır. Başlamış Gmail çağrısını geri alamaz. /devam yalnız duraklatmayı kaldırır. HTTP 401, 403 veya 429 sonrasında sorunu giderip devam edin. Belirsiz sonuçlar otomatik tekrarlanmaz. Gmail'de elle kontrol edin.
- Liste hazırlığı 08.00'den sonra bir sonraki uygun güne başlar, 01.55'te kapanır. İlk çalıştırma bu saatten sonraysa hazır kayıt yokken o sabah gönderim yapılamaz. Bekleyenler yeniden kontrol edilir. Pazartesi–cumartesi 02.00–07.59 arasında en az 240 saniye ara, kayan saatte 15 ve günde 90 üst sınırı vardır. İdeal son saat 07.56'dır. Cron gecikmesi kapasiteyi düşürebilir. 08.00'de veya ilk sonraki çalışmada tek özet denenir. Telegram kesintisinde özet kaçabilir. Gmail kabulü teslimat kanıtı değildir.
- Pazar ve tam tatiller atlanır. Yarım günlerde tatil 13.00'te başladığından sabah penceresi açıktır. 20 Mart 2027 00.00 itibarıyla araştırma ve kampanya gönderimleri durur. Tarihler [DHMİ AIP GEN 2.1](https://dhmi.gov.tr/AIPDocuments/LT_GEN_2_1_en.pdf) ve [2429 sayılı Kanun](https://cdn.tbmm.gov.tr/KKBSPublicFile/D22/Y1/T7/WebOnergeMetni/aaa58327-f335-4f08-aaa7-9be7f25faedc.pdf#page=7) esas alınarak calendar.json içine işlendi.

## Ücretsiz sınırlar ve doğrulama

[Workers Free](https://developers.cloudflare.com/workers/platform/limits/) günde 100.000 istek, çağrı başına 50 alt istek, 10 ms CPU ve değişken başına 5 KB sınırı bildiriyor. Dakikalık Cron günde 1.440 çalışmaya karşılık gelir. [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/) günlük 5 milyon satır okuma, 100.000 satır yazma ve toplam 5 GB depolama sağlar. [Gmail API](https://developers.google.com/workspace/gmail/api/reference/quota) kullanıcı ve proje başına dakikada 6.000 birim, gönderim başına 100 birim bildiriyor. [Kişisel Gmail'in günlük sınırı](https://support.google.com/mail/answer/22839?hl=tr) ayrıca geçerlidir.

calendar.json ile daily, hourly, interval, pages ve checks ayarlanır. Uygulama hedef gün başına en fazla 16 kaynak sayfası ve 400 site kontrolü yapar. Dakikada bir site kontrol edilir. Hesaptaki diğer uygulamaların kullanımını ve kota değişikliklerini otomatik ölçmez. Ücretsiz pay azalırsa pages ve checks değerlerini düşürüp yeniden yayımlayın. Sınır aşılırsa işler aksayabilir. Üretimde 10 ms CPU sınırı özellikle büyük HTML ve site listelerinde ayrıca izlenmelidir.

TEST.txt yerel test çıktısıdır. Gerçek Wikidata sorgusunda 20 kayıt okundu. Canlı şirket sayfaları, MX, özel JSON dizini, hesaplar, webhook ve uçtan uca teslimat doğrulanmadı. Yerel D1 geçişi, TypeScript kontrolü ve Wrangler kuru paketleme denendi.

## Yerel dashboard

Node.js 24 ile npm ci ve yerel D1 geçişinden sonra aynı klasörde npm run dashboard çalıştırın. http://127.0.0.1:8791/ adresini açın. Dashboard yalnızca yerel D1 verilerini okur ve görünürken 30 saniyede bir yenilenir. Worker'ın test modu .dev.vars dosyasından okunur. Uzak Cloudflare verileri ve gerçek zamanlı Worker sağlığı izlenmez. Sunucu kapanırsa komutu yeniden çalıştırın. Yeni bir klasöre kurulumda kişisel kayıtlar otomatik taşınmaz.
