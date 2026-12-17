# Changelog

## [1.24.0] - 2026-12-17

- Изоляция портов приложения при деплое и откате, защита nginx, мониторинг Redis и оповещения в Telegram.
- Геолокация через ipwho.is с резервным провайдером и общим лимитом 3 секунды.
- Структурированные ошибки с маскированием секретов и ограничение размера журналов контейнера.
- Удалена неиспользуемая разметка поиска SearchAction.

## [1.23.4] - 2026-11-15

### Исправлено
- fix(seo): canonical детальных страниц портфолио — generateMetadata лежала в metadata.tsx (игнорируется App Router), все ~7 детальных страниц наследовали title/canonical каталога /portfolio → Google считал их дублями и не индексировал (GSC Coverage 2026-11-15); generateMetadata перенесена в [slug]/page.tsx без изменения поведения (двойной lookup slug/legacy-id, fallback title/description, ogImage, canonical), мёртвый metadata.tsx удалён; +11 автотестов (875bad8)

## [1.23.3] - 2026-11-10

### Исправлено
- fix(geo): город пользователя не определялся на проде с 04.11 (2-й DNS-инцидент за месяц) — Docker НЕ наследует хостовый systemd-resolved (127.0.0.53) для контейнеров, а подставляет дефолтные 8.8.8.8/8.8.4.4, которые с 04.11 заблокированы сетью хостера (ETIMEOUT из контейнера; 1.1.1.1 тоже недоступен, Яндекс-DNS 77.88.8.8/77.88.8.1 — 19-27 мс; на хосте systemd-resolved сам переключился на 77.88.8.8, поэтому с хоста всё «работало»); все ipLookup таймаутили на 6с → city=null у 18+ расчётов с 04.11, нет «📍 Локация» в телеграме; фикс: явные dns 77.88.8.8/77.88.8.1 в docker-compose.yml, deploy-vps.sh ($DNS_ARGS во все 5 docker run: direct/blue/green/retry/rollback) и шаблоны SKILL_DEVOPS_PROD.md; + Direct-IP фолбэк гео-провайдеров по образцу TELEGRAM_API_IP (новый src/lib/geo-proxy.ts, env IPAPI_DIRECT_IP/IPWHO_DIRECT_IP, undici Agent с перехватом lookup, hostname сохраняется → корректный SNI/Host), включается на проде через .env; +9 автотестов (geo-proxy: инициализация/кэш/лог/сброс, сервис: dispatcher передаётся/не передаётся); бэкфилл города за 04.11–10.11 после деплоя (ЧТЗ_Фикс_Геолокация_DNS_контейнера_2026-11-10)
- fix(telegram): ретраи отправки сообщений (заявки, контактные формы, дайджест) — sendTelegramMessage в telegram/bot.ts отправлял одной попыткой без таймаута, при сетевых волнах хостера (RST) сообщения терялись молча; теперь 3 попытки × таймаут 8с, backoff 1с/3с, ретраи на сетевые ошибки/429/5xx (паритет с analytics-notifier), console.* → структурированный logger (Правило 8); +8 автотестов (ЧТЗ_Телеграм_Ретраи_Отправки)

## [1.23.2] - 2026-11-02

### Исправлено
- fix(deploy): баги деплой-скрипта, ломавшие CI-деплой (v1.23.1 доставлен вручную) — docker pull из GHCR без ретраев падал на пакетлоссе сети хостера (connection reset) → ретрай-цикл 3×5с; локальный build-фолбэк валился с invalid tag: workflow экспортирует GITHUB_REPOSITORY с uppercase (Fences-of-the-curtain), а Docker-теги обязаны быть lowercase — фолбэк теперь пробрасывает compose явный lowercase-репозиторий и нужный тег, убрана подмена GHCR_IMAGE на несобираемое имя; DNS_ARGS/compose dns принудительно ставили деградировавшие DNS хостера 46.254.x (первопричина инцидента геолокации 23.10–02.11) во все docker run — удалено, контейнеры наследуют хостовый resolv.conf (systemd-resolved → публичные резолверы), иначе следующий CI-деплой откатил бы DNS-фикс (ЧТЗ_Фикс_Деплой_Скрипта)

## [1.23.1] - 2026-11-02

### Исправлено
- fix(geo): город пользователя не определялся на проде с 23.10 — деградация DNS-резолверов хостера VPS (резолв 5-40с/ETIMEOUT) + жёсткий таймаут 3с без ретраев в ipLookupService; все лукапы ip-api.com обрывались → city=null у расчётов (БД: до 22.10 — 100% с городом, после — 0%) и нет строки «📍 Локация» в телеграм-уведомлениях; ipLookupService переписан: таймаут 6с, 2 попытки на провайдера, фолбэк-провайдер ipwho.is, структурированный logger (Правило 8), формат локации защищён от null (BUG-001); +16 автотестов (happy/error/edge/логирование); скрипт бэкфилла prisma/scripts/backfill-estimate-city.ts — восстановление города у записей с 23.10 по сохранённому IP (идемпотентен, E2E-смоук на временной БД); инфраструктура: на VPS systemd-resolved переключён с резолверов хостера 46.254.22.138/23.138 на публичные 1.1.1.1/8.8.8.8/77.88.8.8 (ЧТЗ_Фикс_Геолокация_Город_Пользователя)

## [1.23.0] - 2026-10-22

### Добавлено
- feat(metrika): смена счётчика Яндекс.Метрики 108488683 → 113732868 — дефолтные значения NEXT_PUBLIC_YANDEX_METRIKA_ID в build-аргах прод-образа и CI; .env (dev и VPS) обновляются вне git (ced7c24)
- feat(contacts): SSR контактных данных — серверная выборка contactInfoService (Prisma + Redis-кэш TTL 300) в root layout, контакты видны краулерам без JS; +3 тест-файла (995ff18)
- feat(seo): техаудит P0/P1/P2 — logo 600×60, SearchAction в WebSite JSON-LD, sameAs+Авито, полный адрес в Organization, честный datePublished, slug-URL портфолио с 308-редиректами со старых cuid/UUID, alt-шаблон, приоритет /about; +20 автотестов (6f7277e)
- feat(seo): посадочная «Смета на забор» /smeta-na-zabor — структура сметы по долям, примеры 3 материала × 6/10/15 соток, чек-лист сметы, LeadForm, FAQ 6 + JSON-LD; +12 автотестов (e00a0bc)
- feat(seo): AEO-фиксы — llms.txt, ceny.md (машиночитаемый прайс), политика AI-ботов в robots.ts по группам, dateModified в Article JSON-LD, видимая дата «Обновлено» на статьях; +9 автотестов (e441d6a)
- feat(skills): seo-development — обязательный скилл SEO-разработки по 4 книгам: 10 железных правил, чек-листы, JSON-LD матрица, AI-SEO/AEO (07e4b7c)

### Исправлено
- fix(contacts): честное логирование DB-пути contactInfoService — флаг cached:true заменён на source:'db'; +тест мержа при fetch hasData=false, покрытие провайдера 41%→100% (2818a1b)

## [1.22.1] - 2026-10-20

### Исправлено
- fix(portfolio): фото портфолио не отображались на проде после v1.22.0 — холодная AVIF-конвертация больших оригиналов (до 5.2 МБ PNG) через /_next/image занимала 10-45с+ и таймаутила, браузер получал onError → заглушки «Нет фото»; отключён AVIF (formats: только image/webp, конвертация ~0.7с), ImageWithFallback получил проп sizes, листинг портфолио передаёт sizes для 3-колоночной сетки (браузер запрашивает ~400-600px вместо w=1920/3840); +10 автотестов (ЧТЗ_Фикс_Фото_Портфолио_AVIF)

## [1.22.0] - 2026-10-20

### Добавлено
- feat(seo): SEO-расширение по кластерам Wordstat — 5 новых посадочных, 3 статьи блога, секции на существующих страницах (ЧТЗ_SEO_расширение_Wordstat) (6c5e524)
- feat(contacts): реквизиты ИП и работа с юрлицами на странице контактов — карточка-оффер, полные реквизиты с кнопкой «Скопировать», Яндекс-карта с меткой производства, бейдж «Работаем с юрлицами» на главной, +13 автотестов (38ef8f9)
- feat: сетка карточек расчёта на главной — забор, навес, ворота, калитка, гараж (fb79ca5)

### Исправлено
- fix(seo): SEO-фиксы по книгам — укороченные title/description под лимиты, robots: Disallow /api, честный lastmod в sitemap, вариативные title/description/FAQ гео-страниц, доставка по зонам от МКАД, next/image в галереях (c0f9418)

### Инфраструктура
- chore(docker): preview-compose — запуск app из собранного образа без bind-маунтов (df322e6)

## [1.21.1] - 2026-10-06

### Изменено
- feat(pricing): цена гаражей из сэндвич-панелей 35 000 → 40 000 ₽/м² — пересчитана вся таблица размеров (3×4 — от 480 000 ₽, 3×6 — от 720 000 ₽, 4×4 — от 640 000 ₽, 4×6 — от 960 000 ₽, 6×6 — от 1 440 000 ₽), обновлены hero, FAQ, SEO title/description, JSON-LD, блоки на /navesy/pod-klyuch-ceny и /navesy/na-zimu-ot-snega; цены профлиста и кирпича в сравнении без изменений; тесты обновлены на все 5 цен (ЧТЗ_Цена_Гаражи_40000)

## [1.21.0] - 2026-10-06

### Добавлено
- feat(seo): посадочная «Гаражи из сэндвич-панелей» — /garazhi-iz-sendvich-panelej: таблица цен по размерам 3х4–6х6 от 35 000 ₽/м² под ключ, чек-лист «под ключ», сезонный блок «Тёплый гараж на зиму», сравнение сэндвич/профлист/кирпич, FAQ 8 + Service/FAQPage/BreadcrumbList, LeadForm с селектором размера; перелинковка с главной и навесов, +URL в sitemap, +16 автотестов (1d78bda)
- feat(seo): реализация ЧТЗ v6 — ZN-1: таблица соток дополнена «21 сотка» и «50 соток», секции «Как рассчитать периметр» и «Стоимость забора на N соток»; ZN-2: фото-блок евроштакетника шахматкой; ZN-4: анкоры + карточка «Забор на 6 сотках»; ZN-5: мини-таблица соток→метры на 32 гео-страницах, +64 автотеста (cbecf8d)

### Исправлено
- fix(ui): убран текст «Позвонить» в hero-кнопке главной — осталась иконка трубки и номер (tel:-ссылка, трекинг phone_click) (f31b4e7)

## [1.20.0] - 2026-09-22

### Добавлено
- feat(seo): пакет SEO-страниц — посадочные «Забор на 6 сотках», «Навесы на зиму от снега», «Навесы под ключ — цены», «Сколько погонных метров в сотках», «Сколько стоит забор — сравнение»; компоненты LeadForm + SeasonCountdown; +5 URL в sitemap, анонс в /blog (2372483)
- feat(legal): реквизиты ИП на сайте — страница /rekvizity, юр.строка в футерах, legalName/taxID в Organization JSON-LD, +14 автотестов (c9b7beb)
- feat(ui): мобильная кнопка «Позвонить» в hero главной + трекинг phone_click (6895d8b)

### Исправлено
- fix(calculator): сетка-рабица — лаги не рассчитываются (не нужны конструктивно), скрыт селектор «Количество лаг», +3 автотеста (babfc9c)
- fix(ui): фон шапки при скролле — glass-header вместо glass, фикс «жёлтого пятна» (1353d87)
- fix(ci): Telegram-уведомления деплоя — приоритет TELEGRAM_API_IP над мёртвым прокси (bb9c1f8)

### Инфраструктура
- fix(infra): явный DNS провайдера в docker-compose.yml и deploy-vps.sh — фикс медленного резолва и геолокации по IP на VPS (2372483)
- fix(docker): базовый образ node:20-bullseye-slim → node:20-bookworm-slim — Debian 11 EOL, пакеты deb11* дают 404 на deb.debian.org, сборка образа падала

## [1.19.1] - 2026-09-07

### Изменено
- refactor(seo): полное удаление подсистемы SEO-мониторинга позиций — сервисы (positionCollector, serpParser, torManager, seoChangeNotifier), API (admin/seo-monitoring, cron/seo-positions), админ-страница, модели SeoKeyword/SeoPosition, tor-сервис, SEO-env; контентный SEO не тронут (bda8fdd)

### Инфраструктура
- chore(deploy): deploy-vps.sh — автоудаление устаревшей crontab-записи POST /api/cron/seo-positions на VPS (эндпоинт удалён вместе с SEO-мониторингом)

## [1.19.0] - 2026-09-06

### Добавлено
- feat(seo): реализация ЧТЗ v3 — Шатура на главной, размерные посадочные навесов, хаб «забор по соткам», «Монтаж за 1 день» (bc747d0)

### Исправлено
- fix(telegram): retry-логика отправки уведомлений в analytics-notifier (3 попытки, backoff, таймаут 8s, обработка 429/5xx/network) — фикс потери уведомлений (bb5cf1b)
- fix(ci): deploy-vps.sh healthcheck timeout 90s → 180s (afc5dc8)

## [1.18.2] - 2026-08-29

### Исправлено
- fix(metrics): переименование `business_visitor_geo_24h{city}` → `business_geo_visitors_24h{city}` в `/metrics/tracking` для соответствия контракту `ЧТЗ_Централизованный_мониторинг.md` (дашборд site-business.json настроен на новое имя; ранее панель «Гео посетителей» была пуста из-за расхождения в порядке слов) (4f33181)

### Документация
- docs: ЧТЗ по фиксу интермитентных 502 ошибок на проде (nginx → IPv6 loopback) — выполнено 25.08.2026

## [1.18.1] - 2026-08-29

### Добавлено
- feat(metrics): блоки «Клики по телефону» (KPI + по дням) и «Гео посетителей» на дашборде бизнес-метрик; листы в XLSX-экспорте
- feat(metrics): метрика business_visitor_geo_24h{city} в /metrics/tracking; агрегация analytics:geo:daily (город по IP на старте сессии)
- feat(metrics): трекинг кликов по телефону на всех публичных tel:-ссылках (гео-страницы городов, «Навесы под ключ», AboutCTA, портфолио)

## [1.18.0] - 2026-08-29

### Добавлено
- feat(admin): полные бизнес-метрики — дашборд с KPI-трендами, воронкой, таймлайном, причинами отмен, менеджерами и экспортом XLSX (ЧТЗ) (2a4a735)

## [1.17.0] - 2026-08-25

### Добавлено
- feat(seo): гео-страницы Подмосковья — 32 города + 3 хаба направлений + страница «Навесы под ключ» (ЧТЗ) (80e1a2a)

## [1.16.0] - 2026-08-24

### Добавлено
- feat(monitoring): подключение к централизованному мониторингу (d730eac)

### Изменено
- chore(opencode): подключить AGENTS.md и скилл zabor-naves в конфиг проекта (7a9631e)

## [1.15.1] - 2026-08-21

### Исправлено
- fix(seo): убран Crawl-delay: 1 из robots.txt для Яндекса — искусственно замедлял обход робота (ЧТЗ_SEO_Фиксы_Яндекс)
- fix(seo, infra): починено www-зеркало — сертификат расширен SAN www.zabor-i-naves.ru + 301 редирект на основное зеркало (VPS nginx)

## [1.15.0] - 2026-07-07

### Добавлено
- feat(telegram): прямой IP-резолв api.telegram.org (TELEGRAM_API_IP) (0bcf2b3)

### Исправлено
- fix: убрать стоимость из блока гаража на главной — «Индивидуальный расчёт» (320892e)
- fix(telegram-proxy): undici lookup — массив-форма [{address,family}] (e4164ea)
- fix(telegram): проброс TELEGRAM_WEBHOOK_SECRET в прод-контейнер (e937b3d)

## [1.14.2] - 2026-06-17

### Исправлено
- fix: упрощение калькулятора навеса — скрыты лишние поля + улучшен ввод чисел (e8630b2)
- fix: отступ заголовка «Калькулятор навеса» под fixed-хедер на мобильных (e9c686e)

## [1.14.1] - 2026-06-17

### Исправлено
- fix: валидатор truss-профилей/покрытий — закупочные цены `.nullable()` (POST /api/admin/truss-profiles и truss-roof-coverings перестали возвращать 400 при null)
- fix: скрыто поле «Столбы» из калькулятора навеса (не используется в текущем расчёте L×W×8500)
- fix: canopyParameters в заявке — postTypeId/postTypeName опциональны
- fix: логирование ZodError в POST truss-profiles/truss-roof-coverings (раньше «немые» 400)

### Добавлено
- feat: seed-данные навесов (покрытия крыши) для работы калькулятора

## [1.14.0] - 2026-06-17

### Добавлено
- feat: переделка калькулятора навесов — данные из справочников БД (столбы, покрытия крыши) (28e6add)
- feat: добавить поле «Высота конька» (0.5–2 м) в калькулятор навесов (1e45b98)
- feat: простой расчёт навеса (Длина × Ширина × 8500 ₽), модалка только по кнопке «Оформить заявку» (8126388)
- feat: стоимость навеса попадает в заявку и отображается в админ-панели (10f0b7f)

### Исправлено
- fix: отображение двух акций на главной — убрать Redis-кэш, сохранить active при редактировании, fade-анимация карусели (0af94dc)
- fix: убрать надпись «Окончательная стоимость определяется после консультации с менеджером» из блоков стоимости калькулятора навесов (194c9f0)

## [1.13.0] - 2026-05-28

### Добавлено
- feat: система акций для заборов — скидки, баннер, отображение в калькуляторе и смете (be3ee7b)
- feat: акция — ограничение по метражу забора (minLength/maxLength) (68c6b48)
- feat(pipeline): правило R8 — обязательные автотесты и логирование (da35591)

### Исправлено
- fix: убрать оранжевую подложку баннера акции, переименовать «Без скидки» → «Итого без скидки» (2582b96)
- fix: увеличить лимит памяти Node.js в dev-контейнере 512→1024MB (FIX ERR_EMPTY_RESPONSE) (65f091b)

## [1.12.1] - 2026-05-27

### Исправлено
- fix: калькулятор забора — graceful fallback при отсутствии таблицы FenceLengthMarkup (P2021)
- fix: CSP — добавлен stats.g.doubleclick.net для Google Analytics 4

## [1.12.0] - 2026-05-27

### Добавлено
- feat: SEO антибан Яндекс — Tor-прокси с ротацией IP, еженедельный cron, Tor-статистика в отчёте (09a7a1c)
- feat: add fence length-based material markup system (dc6a01c)

### Исправлено
- fix: add prisma db push + seed to dev entrypoint (2ae67c8)

## [1.11.4] - 2026-05-22

### Исправлено
- fix: SEO мониторинг — запуск только в 00:00 МСК (убран 09:00) (8f85373)
- fix: SEO парсер Яндекс — обработка редиректов /clck/ и расширенные селекторы SERP (1e81f46)

## [1.11.2] - 2026-05-20

### Исправлено
- fix: SEO мониторинг 504 — асинхронный сбор с поллингом статуса (abab24e)
- fix: SEO мониторинг — восстановление прогресса сбора при навигации + race condition + Redis cleanup on error (624b49d)
- fix: SEO Telegram отчёт — проверено:0 + текущие позиции без изменений (ade7e5e)

## [1.11.1] - 2026-05-19

### Исправлено
- fix: self-healing cron scheduler — startScheduler() в checkAndSend() (530fcd6)
- fix: cloakbrowser в прод-образ + SEO collect через startBatchSession() (5cfc988)
- fix: add --accept-data-loss to prisma db push in entrypoint (ec52e85)
- fix: add @testing-library/dom as explicit dependency for CI (edb2eff)
- fix: add skipLibCheck to dom jest tsconfig for CI compatibility (1496973)
- fix: exclude __tests__ from tsconfig to fix CI type check (336fef8)
- fix: калькулятор ворот — индивидуальный расчёт при ненайденных воротах/калитках (4e335d9)

## [1.11.0] - 2026-05-19

### Добавлено
- feat: SEO-мониторинг позиций + фикс обработки ошибок ValueSERP API (6984fd0)
- feat: заменить ValueSERP API на собственный SEO-парсер CloakBrowser (5c40bb4)
- feat: SEO-парсер — безопасная батчевая стратегия + Telegram отчёты (9a13e66)
- feat: калькулятор ворот и калиток + фикс обработки ошибок (06ea882)
- feat: dev Docker entrypoint + обновление калькулятора ворот и калиток (2faac4b)
- feat: кнопки калькуляторов на главной — ворота, калитка, навес с визуальной иерархией (3854fbc)

### Исправлено
- fix: SEO-парсер — детект Google sorry page, стоп при блокировке, улучшены селекторы (d50c99f)
- fix: self-healing cron scheduler — startScheduler() в checkAndSend() (530fcd6)
- fix: калькулятор ворот — индивидуальный расчёт при ненайденных воротах/калитках (4e335d9)

## [1.10.3] - 2026-05-12

### Исправлено
- fix: непрозрачный фон мобильного меню вместо glass для читаемости (e0c1cc9)

### Изменено
- docs: ЧТЗ мобильный хедер без иконок (11a41be)

## [1.10.2] - 2026-05-11

### Исправлено
- fix: убрать иконки Telegram и Max из мобильного хедера для улучшения UX (5f4533f)
- fix: диагностика и обработка 404 при удалении номенклатуры из сметы (4c70042)
- fix: add adminEstimate check to Word export guard for admin-created orders (51ba5dc)

## [1.10.1] - 2026-05-05

### Исправлено
- fix: add relative positioning to portfolio image container (80f7a4e)
- fix(ci): use TELEGRAM_PROXY_URL for curl in deploy notifications (964c908)

## [1.10.0] - 2026-05-05

### Добавлено
- feat: редизайн виджета мессенджеров — FAB-кнопка в правом углу с анимациями (pulse ring, glow, wobble, tooltip) (bd96ee1)
- feat: иконки мессенджеров (Telegram + Макс) в хедере и плавающий виджет «Напиши нам» (74a3031)
- feat(seo): SEO-оптимизация на основе анализа Yandex Wordstat — ключевые запросы, JSON-LD, FAQ, блог (4d3ef8e)
- feat(seo): комплексная SEO-оптимизация по результатам аудита (60c9dda)
- feat: Telegram release notifications + portfolio garage category (dc33eba)
- feat: баннер «Гараж из сендвич-панелей» на главной странице с формой заявки (481425c)

### Исправлено
- fix: переместить виджет «Напиши нам» из правого угла в левый (d09b0a9)
- fix(csp): добавить wss://mc.yandex.ru в connect-src для WebSocket Яндекс Метрики (96611d4)
- fix: заменить <a> на Link для клиентской навигации в кнопке «Перейти к заявке» (2c32a6f)
- fix: обработка удалённого исходного расчёта при редактировании сметы (404 fallback) (8be3ce8)

## [1.9.0] - 2026-05-03

### Добавлено
- feat: справочник Автоматика для откатных ворот — модель, CRUD API, калькулятор, админ-страница, Dockerfile фикс (40f74b1)
- feat: добавить AUTOMATION в справочник привязок Работ по монтажу (665912b)

## [1.8.3] - 2026-04-30

### Исправлено
- fix: расчёт длины сетки-рабицы с учётом ворот и калиток (length + gate + wicket) (42490d3)
- fix: ошибка 400 при расчёте сетки-рабицы (lagRows, MeshType seed, PostType forMesh) (ad6aae2)
- fix: связанная фурнитура ворот/калиток не подтягивалась в калькулятор (e76eba0)
- fix: расчёт материала покрытия на полную длину забора включая ворота и калитку (c7973a8)

## [1.8.2] - 2026-04-27

### Исправлено
- fix: убрать отображение цены за погонный метр — ведём всех в калькулятор (76c8b7e)
- fix: починка планировщика ежедневного отчёта Telegram — триггер через healthcheck (b1a1aff)

## [1.8.1] - 2026-04-25

### Исправлено
- fix: timezone UTC+3 во всех Telegram-уведомлениях + встроенный cron статистики в 20:00 МСК (1bd3f30)
- fix: allow Prometheus to scrape metrics from localhost without bearer token (e630fea)

### Добавлено
- feat: add VLESS proxy support for Telegram bot on production (bfb95c2)

## [1.8.0] - 2026-04-24

### Добавлено
- feat: Telegram-бот аналитики — уведомления, команды, геолокация, дневной дайджест (321ae9a)
- feat: админ-калькулятор + фикс 400 в клиентском калькуляторе заборов (9f860a6)
- test: массовое покрытие тестами UI и сервисов (1843 тестов, ~78% coverage) (ada5304)

### Исправлено
- fix: учитывать приоритет при поиске столбов (priority как вторичная сортировка) (ccf4995)
- fix: отображение сметы в заявках созданных через калькулятор администратора (b47fe16)
- fix: убрать цены за п.м. и заменить бетонирование на бутировку щебнем (6d4ce29)
- fix: rename service slugs to singular form + 301 redirects for SEO (6db4b12)
- test: fix jest config and test compatibility (19e1acd)

## [1.7.0] - 2026-04-20

### Добавлено
- feat: SEO-оптимизация — canonical fix, посадочные страницы, блог, перелинковка, FAQ (034012b)

### Исправлено
- fix: add analytics.google.com to CSP connect-src for GA4 (d584293)
- fix: update smoke test expected status for POST /api/calculator/fence (405 → 400) (a7988ae)

## [1.6.2] - 2026-04-19

### Добавлено
- feat: добавить валидацию поля Высота в калькуляторе (аналог поля Длина) (e09040a)

### Исправлено
- fix: исключить столбы forMesh=true из расчётов профнастила и 3D-панелей (d26d78e)
- fix: добавить Google Tag Manager в CSP для разблокировки GA4 скрипта (dfd6998)
- fix: исправить 400 ошибку при расчёте сетки-рабицы (race condition meshOptions) (1860577)
- fix: перенести wait_for_health и switch_nginx перед вызовами в deploy-vps.sh (025ce2d)
- fix: починить падающий тест fenceEstimateService (профнастил 2200мм) и утечку async в audit.ts (d508115)

## [1.6.1] - 2026-04-17

### Добавлено
- feat: add phone link button to portfolio page (b8ff1f3)
- feat: add SiteNavigationElement JSON-LD for search engine sitelinks (5800c29)
- feat: add MESH (Сетка-рабица) to Works and Mounting Hardware reference types (c0d9d8d)
- feat: add Google Analytics gtag.js (G-N4KVS3N0B1) to root layout (e18f705)

### Исправлено
- fix: подбор откатных ворот по ближайшей высоте вместо максимальной (cafaa65)
- fix: подбор откатных ворот — fallback по высоте когда gateHeight < fenceHeight (0a37127)
- fix: add force-dynamic to /api/contact-info route to prevent Next.js response caching (c193920)
- fix: add yandex.ru to CSP frame-src for Yandex Maps widget (f466b1b)

## [1.6.0] - 2026-04-16

### Добавлено
- feat: Google Analytics 4, Search Console verification, SearchAction JSON-LD, calculator metadata (b740306)
- feat: подбор высоты ворот и калитки по высоте забора в калькуляторе (3bbab0f)
- feat: reviews from database instead of dead Yandex Business API (f8f01a7)

### Исправлено
- fix: добавить trackEvent() для метрик Grafana — калькулятор, заявки, телефон, страницы (46444ff)
- fix: вернуть pricePerMeter в Zod-валидатор — фикс 500 при создании столба (da161d3)
- fix: подбор 3D-панели по высоте — приоритет высоты над priority при fallback (8c3ca60)
- fix: контактная информация не отображалась на публичном сайте (66c66a2)
- fix: prod 500 errors — prisma db push + contact info cache invalidation (41911ee)
- fix: replace Link with <a> in CookieConsentBanner to prevent 404 prefetch (6f807f2)
- fix: phone badge visibility, Docker gosu permissions, security ЧТЗ docs (9f4c8a5)
- fix: entrypoint.sh — use heredoc for SQL, make non-fatal on DB check failure (6b4f91a)
- fix: entrypoint.sh — replace bash here-string with POSIX-compatible pipe (bef704c)
- fix: add 2200mm profnastil to test data — fix CI test failure (6215cfc)

## [1.4.1] - 2026-04-15

### Исправлено
- fix: prod 500 errors — prisma db push + contact info cache invalidation (41911ee)
- fix: replace Link with <a> in CookieConsentBanner to prevent 404 prefetch on /privacy-policy (6f807f2)
- fix: phone badge visibility, Docker gosu permissions, security ЧТЗ docs (9f4c8a5)


## [1.4.0] - 2026-04-15

### Добавлено
- feat: калькулятор ферм — модуль расчёта, справочники, API, UI (d00bb3a)
- feat: углы запила стоек на чертеже, анти-наезд текста SVG, детальная смета фермы с Word (6b56555)
- feat: чертёж фермы — цвета текста, антиперекрытие, легенда, фикс масштаба (be9a6c3)
- feat: конвейер прод деплоя — Blue-Green, версионирование, E2E тестирование (81ad17f)
- feat: версионирование + полное E2E тестирование на проде; фикс /api/health (4139200)
- feat: сетка-рабица калькулятор, позиция карандша, фикс пост-типов (df550f8)
- feat: надёжный CI/CD — GHCR, blue-green, мгновенный откат, Telegram (22ae730)
- feat: страница «О нас» — публичная, админ-панель, API, навигация (25b7b7e)
- feat: Cookie Consent Banner с сохранением в БД (51fef00)
- feat: полная SEO-настройка — Яндекс Метрика, JSON-LD, sitemap, 404 (86984c6)
- feat: Grafana метрики, Prometheus endpoint, русификация дашбордов (731dad8)
- feat: оптимизация производительности страницы Столбы — Redis-кэш (4d04ba3)
- feat: обновить ссылки площадок — Юла, убрать 2ГИС/Профи.ру (d720b7c)

### Исправлено
- fix: admin API auth guard, path traversal защита, audit log fix, CI prisma validate (cb272bf)
- fix: подбор профнастила по высоте — сортировка по length ASC (620b74f)
- fix: мониторинг Grafana — метрики корректно собираются (f235455)
- fix: сортировка правых узлов верхнего пояса фермы — ВП-1=ВП-2 (6073c9b)
- fix: убрать поле 'Покрытие' для сетки-рабицы (a5a7ade)
- fix: скрыть тему в мобильном хедере (a5f5ca8)

### Оптимизация
- perf: оптимизация загрузки страниц — Redis-кэш, серверные компоненты (8fe725b)
