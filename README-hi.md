<div align="center">

# dsh-cronkit

**DeepSeek Harness के लिए स्थानीय इवेंट ट्रिगर: POSIX Cron, डिबाउंस्ड `fs.watch`, और लूपबैक `127.0.0.1` HMAC-SHA256 Webhook अनिवार्य बजट सर्किट ब्रेकर के साथ**

वर्तमान संस्करण `v0.2.1` · `DSH >=0.3.0-rc.4 <0.5.0-0` · `Node ^24.22.3 || >=26.13.1` · `Zero Runtime Deps` · `Apache-2.0`

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · **हिन्दी** · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

<!-- automd:compat -->
> संगतता: DSH `>=0.4.0-rc.1 <0.5.0-0` (`0.4.1-alpha.1` PTC डिफ़ॉल्ट मोड के अनुकूल) · Node `^24.22.3 || >=26.13.1` · `Apache-2.0` · शून्य रनटाइम निर्भरता
<!-- /automd:compat -->

## समस्या और उद्देश्य

बिना सीमा के किसी एजेंट को Cron, फ़ाइल वॉचर या Webhook से जोड़ने पर अनियंत्रित टोकन लूप या स्थानीय Webhook पोर्ट के नेटवर्क पर उजागर होने का जोखिम रहता है। `dsh-cronkit` (`perrylink-cron-triggers`) हर ट्रिगर पर प्रति-घंटा रन सीमा, प्रति-रन टोकन सीमा, दैनिक लागत सीमा और री-एंट्रेंसी लॉक अनिवार्य करता है, तथा डिफ़ॉल्ट रूप से रीड-ओनली और `127.0.0.1` लूपबैक पर चलता है।

- **तीन स्थानीय ट्रिगर स्रोत**: POSIX-संगत Cron (`dom`/`dow` OR नियम, `dow=7` रविवार, स्थानीय समय `minuteKey`), डिबाउंस्ड `fs.watch` (अनुपस्थित पथ पर स्पष्ट चेतावनी), और `127.0.0.1` HMAC-SHA256 Webhook (`routePath` 404 जाँच, 1 MiB सीमा पर 413)।
- **अनिवार्य बजट सर्किट ब्रेकर और री-एंट्रेंसी लॉक**: `maxRunsPerHour`, `maxTokensPerRun` और `maxDailyCostUsd` अनिवार्य हैं; सीमा पार होने पर ट्रिगर स्वतः रुककर 500-प्रविष्टि ऑडिट लॉग में दर्ज होता है। `stateFilePath` से एटॉमिक JSON पर्सिस्टेंस समर्थित है।
- **एंटी-रीप्ले सत्यापन और बाहरी Routines आयात (`0.2.0`)**: टाइमस्टैम्प हेडर वाले Webhook कड़ाई से `${timestamp}.${payload}` HMAC सत्यापित करते हैं; `importExternalRoutines` और `buildWebhookVerificationTemplate` शामिल हैं।

## आर्किटेक्चर और डेटा प्रवाह

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/dsh-cronkit-flow-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/dsh-cronkit-flow-light.svg">
  <img alt="dsh-cronkit स्थानीय इवेंट ट्रिगर और बजट सर्किट ब्रेकर आर्किटेक्चर" src="docs/assets/dsh-cronkit-flow-light.svg" width="100%">
</picture>

1. **इवेंट प्रवेश स्तर**: Cron शेड्यूलर, डिबाउंस्ड फ़ाइल वॉचर और `127.0.0.1` HMAC-SHA256 Webhook हस्ताक्षर, रूट और बॉडी सीमा सत्यापित करते हैं।
2. **सर्किट ब्रेकर और लॉक स्तर**: निष्पादन से पहले प्रति-घंटा रन, प्रति-रन टोकन, दैनिक लागत और री-एंट्रेंसी लॉक जाँचा जाता है; उल्लंघन पर ट्रिगर तुरंत विराम पाता है।
3. **रीड-ओनली सुरक्षा और पर्सिस्टेंस**: डिफ़ॉल्ट `readOnly: true` केवल 2 रीड-ओनली टूल दिखाता है; परिवर्तन के लिए राइट मोड और Fail-Closed `ctx.approval` आवश्यक है।

## 3-मिनट क्विकस्टार्ट

### 1. प्लगइन इंस्टॉल करें

```bash
dsh plugin --profile <name> add dsh-cronkit
```

### 2. न्यूनतम कॉन्फ़िगरेशन (`cordis.patch.yml`)

```yaml
- insert:
    - id: perrylink-cron-triggers
      name: 'dsh-cronkit'
      config:
        enabled: true
        readOnly: true
        webhookBindHost: 127.0.0.1
        defaultMaxRunsPerHour: 12
        defaultMaxTokensPerRun: 16000
        defaultMaxDailyCostUsd: 2.0
```

### 3. सत्र में सत्यापन करें

इंस्टॉल के बाद `trigger_list` से सक्रिय ट्रिगर व कोटा देखें और `trigger_history` से हालिया ऑडिट लॉग जाँचें (दोनों रीड-ओनली टूल `isConcurrencySafe` चिह्नित हैं)।

## टूल सूची

| टूल | डिफ़ॉल्ट दृश्यता (`readOnly: true`) | उपयोग |
| :--- | :--- | :--- |
| `trigger_list` | डिफ़ॉल्ट रूप से दृश्य | पंजीकृत ट्रिगर और वर्तमान सर्किट ब्रेकर स्थिति दिखाता है |
| `trigger_history` | डिफ़ॉल्ट रूप से दृश्य | निष्पादन इतिहास और ऑडिट लॉग दिखाता है (अधिकतम 500) |
| `trigger_create` | छिपा हुआ (राइट मोड + स्वीकृति) | Cron, `fs.watch` या लूपबैक Webhook ट्रिगर बनाता है |
| `trigger_toggle` | छिपा हुआ (राइट मोड + स्वीकृति) | निर्दिष्ट ट्रिगर को सक्षम या विराम देता है |
| `trigger_run_now` | छिपा हुआ (राइट मोड + स्वीकृति) | बजट और री-एंट्रेंसी सीमा में ट्रिगर एक बार तुरंत चलाता है |

## कॉन्फ़िगरेशन

संपूर्ण विवरण [docs/configuration.md](docs/configuration.md) में देखें:

| कुंजी | डिफ़ॉल्ट | विवरण |
| :--- | :--- | :--- |
| `enabled` | `true` | `dsh-cronkit` ट्रिगर शेड्यूलर सक्षम करें |
| `readOnly` | `true` | रीड-ओनली स्विच (राइट टूल छिपाता है और `tools/pre-execute` पर बाईपास रोकता है) |
| `webhookBindHost` | `127.0.0.1` | स्थानीय Webhook बाइंड होस्ट (डिफ़ॉल्ट केवल लूपबैक) |
| `stateFilePath` | `""` | ट्रिगर कॉन्फ़िग व स्थिति के एटॉमिक JSON पर्सिस्टेंस का वैकल्पिक पथ |
| `defaultMaxRunsPerHour` | `12` | नए ट्रिगर के लिए डिफ़ॉल्ट प्रति-घंटा अधिकतम रन सीमा |
| `defaultMaxTokensPerRun` | `16000` | नए ट्रिगर के लिए डिफ़ॉल्ट प्रति-रन अधिकतम टोकन सीमा |
| `defaultMaxDailyCostUsd` | `2.0` | नए ट्रिगर के लिए डिफ़ॉल्ट दैनिक लागत सीमा (USD) |

## सुरक्षा सीमाएँ और विकास सत्यापन

- **तीन-स्तरीय रीड-ओनली और लूपबैक सीमा**: Webhook केवल `127.0.0.1` पर बंधा है और HMAC-SHA256 अनिवार्य है; राइट टूल डिफ़ॉल्ट रूप से छिपे हैं और राइट मोड में Fail-Closed `ctx.approval` अनिवार्य है।
- **स्थानीय सत्यापन और पारिस्थितिकी तंत्र**: टाइपचेक, बिल्ड, टेस्ट, G1–G8 गेट और 11-भाषा README सिंक के लिए `pnpm run check` चलाएँ। प्लगइन सूची [docs/family.md](docs/family.md) में देखें। [Apache-2.0](LICENSE) लाइसेंस।
