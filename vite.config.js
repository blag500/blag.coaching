import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

/* Коя сглобка е това.
   Един и същ ред в client_errors от вчерашната и от днешната версия е един и
   същ ред само на пръв поглед — без това не се вижда дали нещо е поправено
   или още гърми. */
const BUILD = new Date().toISOString().slice(0, 16).replace('T', ' ')

export default defineConfig({
  define: {
    __APP_BUILD__: JSON.stringify(BUILD),
  },
  server: {
    host: true,
  },
  /* Пет страници: приложението, таблото за инвестициите (/invest/),
     личното табло (/tablo/), бележките (/belezhki/), онлайн магазинът (/shop/) и светът (/svyat/). Другите три ползват
     същия Supabase клиент и същите променливи, но не и обвивката. */
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        invest: 'invest/index.html',
        tablo: 'tablo/index.html',
        belezhki: 'belezhki/index.html',
        shop: 'shop/index.html',
        svyat: 'svyat/index.html',
        vrata: 'vrata/index.html',
        chetec: 'chetec/index.html',
        biblioteka: 'biblioteka/index.html',
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'prompt',
      /* Иконките не се добавят отделно към предварителния кеш: минават през
         филтъра в injectManifest като всеки друг файл. includeAssets и
         иконките на манифеста ги добавяха в обход на него — icon-512 (235 KB)
         и втори път малките. Голямата икона телефонът тегли сам, веднъж,
         при инсталиране. */
      includeManifestIcons: false,
      manifest: {
        name: 'Blag',
        short_name: 'Blag',
        description: 'Твоят персонален фитнес коуч',
        theme_color: '#0A0A0F',
        background_color: '#0A0A0F',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        /* Задържане на иконата отваря трите неща, заради които приложението
           се отваря изобщо. Дотук всеки път беше „влез, изчакай сплаша,
           намери таба" — три докосвания за нещо, което е едно.

           Адресите носят ?tab=, защото навигацията тук е състояние, не
           маршрути; App.jsx чете параметъра веднъж при тръгване. */
        /* Споделяне на снимка право в приложението.
           Най-извървяният път при клиент е „снимай ядене → впиши го", а дотук
           той минаваше през галерията и обратно през приложението. Оттук
           телефонът показва Blag в листа за споделяне и снимката влиза право
           в разпознаването.

           POST, защото файл не се носи в адрес; service worker-ът хваща
           заявката, оставя снимката настрана и препраща на /?share=1 —
           страницата никога не вижда самия POST. */
        share_target: {
          action: '/share',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            title: 'title',
            text: 'text',
            files: [{ name: 'photo', accept: ['image/jpeg', 'image/png', 'image/webp', 'image/*'] }],
          },
        },
        shortcuts: [
          {
            name: 'Впиши храна',
            short_name: 'Храна',
            url: '/?tab=nutrition',
            icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Тренировка',
            short_name: 'Тренировка',
            url: '/?tab=training',
            icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Навици',
            short_name: 'Навици',
            url: '/?tab=compliance',
            icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,jpeg,jpg,webp}'],
        /* Пробната страница на Чийт Код не е част от приложението: снимките ѝ
           са мегабайти, а предварителният кеш ги дава на всеки клиент при
           следващото обновяване. */
        globIgnores: ['posing-lib/**', '**/arms.png', '**/arms.jpeg', 'cheatcode/**', 'cokitchen/**', 'invest/**', 'assets/invest-*', 'tablo/**', 'assets/tablo-*', 'belezhki/**', 'assets/belezhki-*', 'shop/**', 'assets/shop-*', 'svyat/**', 'assets/svyat-*', 'vrata/**', 'assets/vrata-*', 'chetec/**', 'assets/chetec-*', 'biblioteka/**', 'assets/biblioteka-*', 'obekt/**', 'obekt-demo/**', 'assets/Scene-*'],
        /* Предварителният кеш е за обвивката, не за снимките.
           Дотук влизаше всичко — рецепти, ястия, фонове, логото за имейлите —
           около 7 MB, които всеки клиент теглеше при инсталиране и наново
           при всяко обновяване, по мобилни данни. Кодът (js, css, html)
           остава целият, защото без него няма приложение офлайн. От
           картинките остават само малките, които обвивката рисува веднага;
           останалите се кешират при първото им гледане (CacheFirst в
           src/sw.js) и после идват от телефона. Дубликатите падат: иконките
           от манифеста влизаха втори път. */
        manifestTransforms: [(entries) => {
          const seen = new Set()
          const manifest = entries.filter((e) => {
            if (seen.has(e.url)) return false
            seen.add(e.url)
            const image = /\.(png|jpe?g|webp)$/i.test(e.url)
            if (image) return e.size <= 64 * 1024
            /* Код, който повечето хора никога не отварят, не се тегли при
               инсталиране и при всяко обновяване (10.12): английският,
               помощта, началната страница за невлезли, треньорските екрани и
               четецът на баркод (zxing — единственият къс над 300 KB освен
               обвивката). Зареждат се при първа нужда и остават в телефона
               чрез „blag-assets“ в src/sw.js — офлайн работят, след като
               веднъж са отваряни. */
            if (/assets\/(en|HelpPage|LandingPage|CoachPanel|CoachMyDay|OrdersPanel)[.-]/.test(e.url)) return false
            if (/assets\/index-[^/]+\.js$/.test(e.url) && e.size > 300 * 1024) return false
            return true
          })
          return { manifest, warnings: [] }
        }],
      },
    }),
    /* VitePWA слага манифеста на приложението във всяка страница. Бележките
       имат свой (/belezhki/manifest.webmanifest — отделна иконка с известия),
       и два манифеста в една страница оставят iOS да избира. */
    {
      name: 'own-manifest',
      enforce: 'post',
      transformIndexHtml: {
        order: 'post',
        handler: (html) => (html.includes('/belezhki/manifest.webmanifest')
          ? html.replace(/\s*<link rel="manifest" href="\/manifest\.webmanifest"[^>]*>/, '')
          : html),
      },
    },
  ],
})
