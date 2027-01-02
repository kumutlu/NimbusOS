<p align="center"><img src="public/nimbus.svg" width="112" alt="Nimbus, the cloud cat"></p>
<h1 align="center">NimbusOS</h1>
<p align="center"><strong>Give your old tablet a new life.</strong><br>Built for old tablets. Named after our cat. Made for everyone.</p>

NimbusOS is a self-hosted, bilingual web dashboard named after our cat, Nimbus. Your tablet keeps its existing operating system. Run one Node.js server and open the dashboard in a browser. No npm dependencies or dashboard account required.

[Quick start](#quick-start) · [Türkçe](#türkçe) · [Optional devices](#optional-devices)

![NimbusOS home dashboard in Soft and Night themes](docs/themes.jpg)

Our home setup in Soft and Night. The four tabs are Home, News, Markets and More. News brings world and technology stories together. Tap More for the literary clock. Indoor readings and printer progress appear when you connect compatible devices. The screenshot shows an example installation with a custom quote collection.

## Quick start

Use Node.js 22 and Git. Run these commands on your computer or home server.

```sh
git clone https://github.com/kumutlu/NimbusOS.git
cd NimbusOS
npm start
```

Open [the dashboard](http://127.0.0.1:8787/) **on that computer**. Select English or Türkçe, choose your city and set it as home. Nottingham is the example city. Revisit Settings → Location to change it. Local news and some server-side feeds still focus on Nottingham. Layout, language and city are saved in this browser. Notification rules are shared across the server.

### Connect a tablet

On a trusted private network, copy the example file and set HOST to your server’s private IPv4 address. Use a comma-separated list to keep loopback too. Stop the previous server with Ctrl+C before restarting.

```sh
cp .env.example .env
# Edit .env before starting. Example only: HOST=127.0.0.1,192.168.1.20
node --env-file=.env src/server.js
```

Visit http://YOUR-SERVER-IP:8787 on the tablet. Keep the server running. Browser support for fullscreen and screen wake lock varies, especially over HTTP. Tap the settings icon to customise news, widgets and sleep hours.

**Access model:** This app has no built-in login. Anyone who can reach it may read device status, see notifications and change shared settings. Keep it on a trusted network. Do not forward the port to the internet. For a remote Linux server leave HOST at its default and use an SSH tunnel on the client computer.

```sh
ssh -N -L 8787:127.0.0.1:8787 user@your-server
```

Then open http://127.0.0.1:8787 on the client. A remote server needs its own private connectivity to reach home devices. Never expose printers or sensors publicly.

## What’s included

- Weather, air quality, hourly rain, photography and an ambient display.
- World and technology feeds, topic filters, markets and alerts.
- A bilingual clock with original short texts and spoken time. The private book corpus and third-party font files are excluded. System fonts are used.
- Independent portrait and landscape layouts. Settings are available in English and Turkish. Articles retain their original language.

## Optional devices

Use the server environment or a private .env file, never the public directory. Restart after changes. Leave unused values unset.

| Feature | Configuration |
| --- | --- |
| Bambu printer, read only | BAMBU_HOST, BAMBU_SERIAL, BAMBU_ACCESS_CODE and trusted BAMBU_TLS_CA_PATH or BAMBU_TLS_FINGERPRINT_SHA256 |
| Temperature and humidity | ZIGBEE_SENSORS_URL for a compatible JSON endpoint, or TUYA_HUMIDITY_URL for an existing loopback bridge |
| Pi-hole summary | PIHOLE_APP_PASSWORD and PIHOLE_API_URL for your own instance |
| Family tasks | The Queki shortcut opens an external service. QUEKI_TABLET_URL overrides its HTTPS destination. Queki accounts and backend are separate. |

Optional bridges, credentials and personal task records are not bundled. Internet access is needed for live feeds. Location searches and weather coordinates go to Open-Meteo. News, images and markets use third-party services. Their content and usage terms are separate from the MIT licence for this code.

## Maintenance

Upgrading from NottinghamLive? Run `git remote set-url origin https://github.com/kumutlu/NimbusOS.git` in your existing checkout. Keep your current state directory and browser storage. The original configuration names remain compatible.

Run `npm test` before contributing. Check `/api/health` after restarting. Back up .env and NOTTINGHAM_STATE_DIR before upgrading with `git pull --ff-only`. Default state is under ~/.local/state/nottingham-live-community. The example environment uses .state instead. Media cache is in .cache. Keep these files private.

## Türkçe

Adını kedimiz Nimbus’tan alan NimbusOS, eski tabletinizi eviniz için ortak bir bilgi ekranına dönüştürür. Mevcut işletim sisteminizde tarayıcıyla çalışır.

Node.js 22 ve Git kurulu bir bilgisayarda yukarıdaki üç komutu çalıştırın. Aynı bilgisayarda http://127.0.0.1:8787 adresine girin. Türkçe seçip şehrinizi arayın ve ana konum olarak kaydedin. Haber konuları, görünüm ve uyku saatlerini Ayarlar’dan değiştirebilirsiniz.

Tabletten erişmek için .env.example dosyasını .env olarak kopyalayın. HOST alanına sunucunun yerel IP adresini yazın. Önceki işlemi durdurup `node --env-file=.env src/server.js` çalıştırın. Tablette aynı özel ağ üzerinden sunucu adresini 8787 portuyla açın. Uygulamada oturum açma koruması yoktur. Portu internete açmayın. Bulut sunucusu için yukarıdaki SSH tünelini kullanın.

## License

MIT. See [LICENSE](LICENSE).
