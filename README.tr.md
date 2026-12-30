# Demli

Açık Claude Code sohbetlerin, tepside birer bardak çay.

[Tepsiyi tarayıcında dene](https://axelabc00.github.io/demli/tr/) · [Filmi izle](https://axelabc00.github.io/demli/tr/#film) · [English](README.md)

![Bakır tepside dört bardak çay, her biri bir Claude Code sohbetinin adını taşıyor](docs/tepsi.jpg)

Bir sohbeti işine bırakıp unutuyorsun. İşi bitiyor ya da sana bir şey sormak için duruyor, kimse fark etmiyor. Bir saat sonra döndüğünde sohbetin önbelleği de silinmiş oluyor, ilk mesajın bütün yazışmayı önbelleğe baştan yazdırıyor. Bu, normal girdi fiyatının iki katına kadar çıkabiliyor.

Demli açık olan her sohbeti ekranın kenarındaki bir tepsiye koyar. Sohbete geçmeden hepsinin durumunu görürsün.

| Tepside | Anlamı |
|---|---|
| Buhar | Önbellek sıcak, devam etmek ucuz. |
| Koyu, dumansız çay | Önbellek silinmiş, devam edersen her şey baştan okunur. |
| Kaşık karıştırıyor | Claude çalışıyor. Etikette ne yaptığı ve ne kadardır sürdüğü yazar. |
| Kaşık bardağa vuruyor, etiket sarı | Claude seni bekliyor. |
| Kaşık tabakta | İşini bitirdi. |
| Çayın seviyesi | Sohbette kalan yer. |
| Küp şekerler | Çalışan yardımcı ajanlar. |

Bardağa tıklayınca sohbeti **açabilir** ya da **dökebilirsin**. Dökmek sohbeti durdurur; yazışma silinmez, sonra kaldığın yerden açarsın. Terminal ya da iTerm2'deki sohbet kendi sekmesinde açılır; macOS önce izin ister.

## Kurulum

macOS 13 ya da sonrası ve Claude Code gerekir. [Sürümler](https://github.com/AxelABC00/demli/releases) sayfasından `Demli.zip` dosyasını indir, aç, Demli'yi Uygulamalar klasörüne taşı.

Uygulama Apple onayından geçirilmedi, bu yüzden ilk açılışta engellenir. **Sistem Ayarları → Gizlilik ve Güvenlik** bölümünde aşağı inip **Yine de Aç** düğmesine bas. İstersen kendin derle, Apple'ın komut satırı araçları yeter:

```bash
git clone https://github.com/AxelABC00/demli && cd demli && mac/build.sh && open build/Demli.app
```

### Claude Code'un içinde

Aynı bardaklar, uygulama olmadan da sohbetin yanındaki panelde durabilir:

```bash
claude plugin install demli --marketplace AxelABC00/demli
```

Sonra bir sohbette `/demli` yaz. Bardak resimleri Claude masaüstü uygulamasında ve resim gösterebilen terminallerde (Kitty, Ghostty, iTerm2) çıkar, ötekilerde yalnız yazı görünür. Linux'ta da çalışır.

## Kullanım

- Tepsiyi metalinden tutup taşı. Boyunu kenarından çekerek ya da iki parmakla değiştir.
- Fareyle tepsinin üstüne gelince sağ üstte çıkan düğme tepsiyi, seni en çok bekleyen tek bardağa küçültür. Bardağa tıklayınca ya da ⌥⌘D ile geri açılır.
- "Bugünün adisyonu" günün bardaklarını ve model çağrılarını sayar, yardımcı ajanlarınkini ayrı yazar, çayın kaç kez soğuduğunu gösterir. Yanında son yedi günün defteri de gelir.
- İki haber var, ikisi de sen açana kadar kapalı: sohbet soğumadan on dakika önce ve bir sohbet seni bir dakikadan uzun bekleyince.
- Tepsiye sağ tıkla ya da menü çubuğundaki bardağı aç: pencerelerin üstünde ya da widget gibi masaüstünde durması, bakır, pirinç ve gümüş tepsi, kaşık sesi, haberler, boşta kalan bardağı dökme ve adisyon orada.
- "Örnek sohbetleri göster" tepsiyi uydurma sohbetlerle doldurur.

## Gizlilik

Demli, Claude Code'un `~/.claude` içinde tuttuğu dosyaları okur ve gösterir. Sunucusu yoktur, ağa bağlanmaz, hiçbir yere bir şey göndermez, o dosyalara yazmaz. Bir sohbete yapabildiği tek şey onu kapatmaktır; onu da sen bardağı dökünce ya da boşta kalanları dökmeyi açınca yapar.

MIT lisanslıdır. Başkalarına ait dosyalar [THIRD-PARTY.md](THIRD-PARTY.md) içindedir. Anthropic ile bağlantısı yoktur.
