# Çekiliş doğrulama kaydı

Genel katılım kayıtları, kapanış listesi ve sonuçlar bu deponun immutable release alanında saklanır. Çalışan isimleri, sicil numaraları, Excel dosyaları ve kimlik eşleştirme tablosu bu alana girilmez. Her katılımcı her çekiliş için kriptografik olarak rastgele üretilmiş, 32 küçük onaltılık karakterden oluşan bir katılım kodu alır.

## Denetçi

Node.js 24 ve GitHub CLI kurulu bir bilgisayarda bu depoyu klonlayın. GitHub CLI'nin attestation sorgusu için GitHub oturumu gerekebilir.

```sh
cd verification
npm ci --ignore-scripts
npm test
npm run verify:draw -- --draw-id=CEKILIS_KIMLIGI
npm run verify:draw -- --draw-id=CEKILIS_KIMLIGI --participant=KATILIM_KODU
```

Çekiliş kimliğini gerçek küçük harfli kimlikle değiştirin. Araç GitHub API'sinden sabitlenmiş depo kimliğini, immutable release durumunu, yayın zamanlarını ve asset digest'lerini kontrol eder. Açılış ve kapanış arasındaki kayıtları yeniden toplar. Kanonik listeyi, Merkle kökünü, seed commitment'ını, drand quicknet BLS imzasını, kazananları ve imaj manifestinin GitHub Actions attestation'ını denetler. Bir kontrol başarısız olduğunda çıkış kodu 1 olur. İndirilebilir ZIP aynı girdileri taşır. GitHub kayıt zamanlarını ve build provenance'ını doğrulamak için çevrimiçi erişim gerekir.

## Operatör

Korunan main branch'inde Draw registry workflow'unu kullanın. Plan için benzersiz bir kimlik, UTC kapanış zamanı ve kazanan sayısı girin. Register adımında yalnızca yetkili katılımcıların rastgele kodlarını JSON dizisi olarak gönderin. Kayıt GitHub tarafından kapanıştan önce yayımlanmış olmalıdır. Bir kişinin birden çok kod almasını engellemek ve kodu sahibine özel kanaldan teslim etmek kayıt sorumlusunun görevidir. E-postayı veya sicili hash'leyerek kod üretmeyin.

Kapanışta snapshot çalıştırın. Quicknet turu kapanıştan en az beş dakika sonrasına sabitlenir. Snapshot bu turdan önce yayımlanmazsa çekiliş durur. Result adımını o turdan sonra çalıştırın. Aynı draw ID için aynı aşama ikinci bir sonuç oluşturamaz. Açık çekiliş sırasında yeni uygulama sürümü yayımlamak sonraki aşamaları durdurur. GitHub Actions bekleme süreleri için operasyonu önceden planlayın.

## Güven sınırı

GitHub yayın zamanları ve değişmez release asset'leri kayıt otoritesidir. İmzalı build kaynağı ve değişiklik geçmişi kamuya açıktır. Denetçiler kayıtları bağımsız ortamlarında arşivleyebilir. Tek yöneticili model kayıtların kasıtlı eksik bırakılmasını, hizmetin durdurulmasını, deponun silinmesini veya gelecekteki yönetim kurallarının değiştirilmesini önleyemez. Drand erişilemezse aynı tur beklenir. Alternatif tur veya yerel seed ile sonuç oluşturulmaz. Kodun yayımlanması üçüncü taraf medya veya şirket yazılımı için lisans vermez.

İndirilen sonuç ZIP içindeki record.json dosyasını karşılaştırmak için komuta --bundle=record.json ekleyin. Günlük checkpoint workflow'u tüm çekiliş release kayıtlarını bir hash zincirinde toplar, GitHub Actions attestation ile imzalar, temiz bir dizine indirir ve sonuçları geri yükleme sırasında hesaplar. İdari bağımsızlık isteyen denetçiler arşivi ayrı hesapta saklamalıdır.
