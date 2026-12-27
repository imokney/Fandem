# Закрытый пилот Fandem 0.2

[Маршрут приёмки](acceptance.md) · [Эксплуатация](operations.md) · [Восстановление](restore.md)

Для проверки достаточно одного компьютера и трёх **разных профилей** браузера. Вкладки одного профиля используют общую cookie. Учебный канал доступен только на staging. Первое агентство пустое. Внешняя доставка и подключение OnlyFans для испытаний не требуются.

## Вариант 1. Windows, локальный PostgreSQL 17

В новом каталоге установите Git, Node.js 24 с npm и PostgreSQL 17 с клиентскими утилитами. Убедитесь, что 4288 и 8443 свободны. Для учебного прогона используйте отдельный экземпляр PostgreSQL на 127.0.0.1. Локальной роли нужны вход в базу postgres и CREATEDB. В переменной TEST_DATABASE_URL укажите URL вида `postgres://user@127.0.0.1:5432/fandem_test` со своими параметрами. Задайте его через защищённую конфигурацию процесса либо в локальном .env с ограниченными правами. Если нужен пароль, используйте URL-кодирование. Никому не передавайте файл.

```powershell
git clone --branch feature/0.2-team-pilot https://github.com/imokney/Fandem.git
Set-Location Fandem
node --version
npm ci
npm run build
npm run pilot -- bootstrap owner@example.test
node ops/mail.mjs owner@example.test
npm run pilot
```

Создаются отдельная БД `fandem_staging_native` и каталог `.local/staging-native`. Запуск повторно применяет только отсутствующие миграции. Остановка через Ctrl+C в терминале запуска. Следующий запуск — `npm run pilot`. Не запускайте две копии на тех же портах. Для автоматических копий и наблюдения используйте Linux Compose.

Откройте [локальный HTTPS](https://127.0.0.1:8443). Для самоподписанного сертификата сначала сверьте отпечаток с локальным файлом `keys/tls.pem`. В PowerShell используйте `certutil -dump .local/staging-native/keys/tls.pem`. Доверяйте только сертификату своего стенда в отдельном тестовом профиле. Проверить готовность из PowerShell можно командой `curl.exe --cacert .local/staging-native/keys/tls.pem https://127.0.0.1:8443/api/v1/ready`.

Откройте **локальный файл** `.local/staging-native/latest.html` в профиле владельца. Он содержит ссылку с одноразовым секретом. Подтвердите owner@example.test, задайте имя и пароль от 12 символов, добавьте показанный ключ в TOTP-приложение, введите код и сохраните резервные коды. Если ссылка истекла через сутки, повторите команды bootstrap и mail. Если адрес уже подтверждён, войдите обычным способом. Создайте «Север», затем первую учебную карточку. В «Аккаунтах» добавьте вторую. В «Команде» пригласите сотрудников с правами только на первую.

Для каждого письма в другом терминале выполните `node ops/mail.mjs sasha@example.test` или `node ops/mail.mjs lera@example.test` и сразу откройте указанный файл в нужном профиле. Утилита перезаписывает latest.html последним письмом для выбранного адреса. Повторите для сброса пароля. Доступ к каталогу mail равнозначен доступу ко всем тестовым почтовым ящикам. Не давайте его участникам и не публикуйте через прокси.

## Вариант 2. Изолированный Linux с Compose

Проверка хоста — `docker version`, `docker compose version` (v2.24+), `node --version` (24), `df -h`, `timedatectl`, `ss -lnt`. У выделенного пользователя должен быть доступ к Docker и собственному каталогу данных. Не используйте root. Проверьте владельца каталога, резерв свободного места для новой копии и восстановления. Владелец определяет допустимый частный адрес, сертификат и доступ через VPN или туннель. Для отдельного адреса сверить разрешение имени из каждой доверенной сети через `getent hosts`, SAN, срок сертификата и точный HTTPS origin. Открывать публичные порты для проверки не требуется.

Из чистого checkout нужной ревизии в Bash выполните

```bash
set -e
umask 077
export APP_MODE=staging APP_ORIGIN=https://127.0.0.1:8443 PILOT_PORT=8443
export PILOT_DIR="$PWD/.local/staging"
export PILOT_UID=$(id -u) PILOT_GID=$(id -g) BUILD_ID=$(git rev-parse HEAD)
dc() { docker compose -f compose.pilot.yml "$@"; }
npm ci
node ops/init-pilot.ts
dc config --quiet
dc build app maintenance
dc up --no-build -d --wait
curl --cacert "$PILOT_DIR/keys/tls.pem" -fsS "$APP_ORIGIN/api/v1/ready"
dc exec -T app node apps/api/bootstrap.ts owner@example.test
node ops/mail.mjs owner@example.test
```

Для готового сервера вынесите PILOT_DIR за пределы очищаемой директории runner, например в `/srv/fandem/staging`. Сохраните параметры в закрытом файле `/etc/fandem/staging.env` для повторного использования. BUILD_ID поставляет процесс доставки. Заберите только нужное письмо по закрытому каналу. После первичной проверки входа и [контрольного запроса](operations.md) запишите принятую ревизию командой `printf '%s\n' "$BUILD_ID" > "$PILOT_DIR/current"`. Для штатной остановки выполните `dc stop`. Для запуска — `dc up --no-build -d --wait` с теми же переменными. Каталоги данных сохраняются.

### Конфигурация

| Где | Назначение |
|---|---|
| [.env.staging.example](../../.env.staging.example) и [.env.production.example](../../.env.production.example) | APP_MODE, APP_ORIGIN без завершающего слеша, PILOT_PORT на 127.0.0.1, отдельные PILOT_DIR, PILOT_UID и PILOT_GID. Для production обязателен пустой MAIL_DIR и собственный HTTPS origin. |
| `ops/init-pilot.ts` | Генерирует независимые случайные keys/admin, db, url, mfa и backup. На staging добавляет tls.pem и tls.key для localhost и 127.0.0.1. Для production владелец отдельно размещает сертификат с цепочкой и ключ. Существующие ключи автоматически не меняются. |
| `compose.pilot.yml` | Службы db, app с обработчиком, https, maintenance. Внутренние 5432 и 4173 не опубликованы. Наружу только loopback. У каждой среды отдельные сеть, БД, media, metrics, copies и ключи. Для сети Docker проверить принадлежность доверенному диапазону 172.16.0.0/12. Через прокси передаётся адрес соединения, входные forwarded-заголовки отбрасываются. |
| `$PILOT_DIR/transport.env` | Только для разрешённой отправки в production явно задать SMTP_ENABLED=true, SMTP_FROM, SMTP_HOST, SMTP_PORT (по умолчанию 465, TLS), SMTP_USER и SMTP_PASS. Без доставки первичная регистрация невозможна, состояние будет failed. В staging SMTP запрещён. |
| `transport.env` и `storage.env` | При замене диска на приватное S3 одинаковые endpoint, bucket и регион для приложения и копирования, отдельные ключи подходящих прав. Имена переменных перечислены в примере production. HTTPS и имя бакета с названием среды обязательны вне локального теста. Проверить HeadBucket, запись с условием отсутствия, чтение, удаление пробного объекта и запрет публичного доступа. Для диска проверьте права чтения и записи приложения. |

Рабочая конфигурация проходит отдельную инициализацию в собственном PILOT_DIR. До запуска положите туда закрытые TLS-файлы, настройте разрешённую почту и защитите каталоги режимом 0700, файлы 0600. Не подключайте данные staging к рабочей установке. Значения из env_file видны администратору Docker. При использовании secret mounts приложение понимает DATABASE_URL_FILE, MFA_KEY_FILE, SMTP_PASS_FILE и S3_SECRET_KEY_FILE. Запрещены дубли прямых значений, тестовые параметры и демовход. При утрате ключей используйте процедуру восстановления. Первый владелец в production получает одноразовое письмо через разрешённый SMTP по адресу, который администратор передаёт вместо тестового.

## Доставка

[Проверки PR](../../.github/workflows/crm.yml) используют одноразовую БД, без доступа к окружениям доставки. [Выкладка](../../.github/workflows/pilot.yml) выключена до настройки отдельных защищённых GitHub Environments и выделенных Linux runner с метками fandem-staging или fandem-production. Ограничьте runner только доверенным workflow из main, запретите выполнение PR на сервере. Нужны Git, Docker Compose, Node 24, npm, для production также gh. Окружение production должно требовать одобрения владельца. Файлы `/etc/fandem/{staging,production}.env` содержат параметры выше, CANARY_FILE и при собственном CA — NODE_EXTRA_CA_CERTS. Секреты остаются на выделенном хосте.

Для принятого main автоматический staging требует успешный push-run Fandem CRM и переменную репозитория `FANDEM_STAGING_ENABLED=true`. Production требует `FANDEM_PRODUCTION_ENABLED=true`, ручной запуск из main с `DEPLOY PRODUCTION`, проверку CI конкретного SHA и одобрение окружения. Образы собираются на месте с тегом SHA. При первой установке выполните шаги вручную, включая создание проверочного пользователя. Обновление предполагает существующие образы и current. Порядок отката описан в [операциях](operations.md). Для этой приёмки внешние серверы, DNS, настройки GitHub Environments и рассылка не менялись.
