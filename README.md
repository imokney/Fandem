<p align="center">
  <img src="spec/Fandem-MVP/design/assets/mark.svg" width="56" alt="Fandem">
</p>

<h1 align="center">Fandem</h1>

<p align="center">
  CRM для команды авторов и операторов.<br>
  Переписка, контент и финансовые отчёты в одном рабочем пространстве.
</p>

<p align="center">
  <a href="spec/Fandem-MVP/Fandem-Brief.pdf">Обзор проекта</a> ·
  <a href="spec/Fandem-MVP/Fandem-MVP.md">Задание FD-001</a> ·
  <a href="spec/Fandem-MVP/README.md">Документация</a> ·
  <a href="spec/Fandem-MVP/docs/10-acceptance.md">Приёмка</a>
</p>

[![Обзор владельца в Fandem](spec/Fandem-MVP/design/screens/home.png)](spec/Fandem-MVP/design/screens/home.png)

[Итоги смены и переход к начислениям](docs/0.2/shift-motion.md) · [Запуск и проверка](RUNBOOK.md)

## Командный пилот 0.2

Откройте [инструкцию запуска](docs/0.2/deploy.md). Сборка для проверки доступна в [PR #4](https://github.com/imokney/Fandem/pull/4) с базой `main` после принятия [исправлений 0.1.1](https://github.com/imokney/Fandem/pull/3). Для трёх участников понадобятся три профиля браузера, тестовые адреса и приложение TOTP для владельца.

В Windows с Node.js 24, локальным PostgreSQL 17 и переменной TEST_DATABASE_URL для отдельного тестового экземпляра выполните из корня ветки `feature/0.2-team-pilot`

```powershell
npm ci
npm run build
npm run pilot -- bootstrap owner@example.test
node ops/mail.mjs owner@example.test
npm run pilot
```

Перед обновлением Compose проверьте [общие настройки S3 и раздельные ключи](docs/0.2/deploy.md#конфигурация). Проверки повторных запросов, очереди, источника и восстановления собраны в [протоколе PR #4](docs/0.2/acceptance.md#повторная-проверка-pr-4).

[Локальный вход по HTTPS](https://127.0.0.1:8443) · [Первое приглашение и сертификат](docs/0.2/deploy.md) · [Маршрут на 10–15 минут](docs/0.2/acceptance.md) · [Контракт пилота](packages/contracts/pilot.openapi.json) · [Матрица источников](docs/0.2/provider-matrix.md)

Откройте `.local/staging-native/latest.html` в профиле владельца. Адрес подтверждается одноразовой ссылкой из локальной почты. Зарегистрируйтесь, сохраните резервные коды и создайте агентство. Добавьте карточку с учебным каналом. Владелец приглашает операторов из «Команды». На стенде используются только вымышленные данные. Рабочая конфигурация изолирована и исключает обучение и демовход.

## Запуск локальной CRM 0.1.1

В ветке `fix/0.1.1-shift-motion` из каталога проекта запустите Docker Desktop и выполните

```sh
docker compose up --build
```

Откройте [Fandem](http://127.0.0.1:4173). Для общей смены используйте три независимых профиля браузера. Марк управляет командой, Саша и Лера работают с чатами после открытия смены. Внешние отправки, публикации и платежи отключены. Доступ рассчитан на доверенный компьютер с вымышленными данными.

[Установка и восстановление](RUNBOOK.md) · [Результаты испытаний](ACCEPTANCE.md) · [Ограничения](KNOWN_ISSUES.md) · [Решения](DECISIONS.md) · [Статус этапов](PROGRESS.md) · [Рабочий OpenAPI](packages/contracts/openapi.json)

## Посмотреть утверждённый прототип

Скачайте [автономный HTML](spec/Fandem-MVP/design/Fandem-Motion.html) через кнопку **Download raw file** на странице файла и откройте его в браузере. Внутри уже есть стили, иллюстрации и тестовые данные. Установка зависимостей для просмотра не нужна.

1. В профиле Саши откройте «Чаты» и посмотрите, как устроена передача диалога Лере.
2. В настройках вида сравните «Фокус», «Баланс» и «Максимум». Измените порядок виджетов и скорость анимаций.
3. Переключитесь на Иру и Mia, чтобы сравнить календарь контент-менеджера и рабочее место модели.

| [Чаты оператора](spec/Fandem-MVP/design/screens/operator-dark.png) | [Календарь контента](spec/Fandem-MVP/design/screens/content.png) |
|:---:|:---:|
| [![Тёмная тема](spec/Fandem-MVP/design/screens/operator-dark.png)](spec/Fandem-MVP/design/screens/operator-dark.png) | [![Контент-менеджер](spec/Fandem-MVP/design/screens/content.png)](spec/Fandem-MVP/design/screens/content.png) |

[Мобильный чат](spec/Fandem-MVP/design/screens/phone-chat.png) · [Настройки вида](spec/Fandem-MVP/design/screens/personal.png) · [Проверка альбома](spec/Fandem-MVP/design/screens/overlap.png) · [Все 31 состояние](spec/Fandem-MVP/design/screens)

## Объём MVP

| Этап | Результат | Критерии |
|---|---|---|
| G1 · Основа | Два тестовых аккаунта, пять ролей, сессии, миграции и постоянное хранение | T01–T04 |
| G2 · Интерфейс | Настройки каждого пользователя, адаптивность, темы и анимации | T05–T09 |
| G3 · Смена | Передача чатов, контакты, задачи, восстановление после потери связи | T10–T21 |
| G4 · Контент | Альбомы, согласование, календарь, деморассылки и правила | T22–T28 |
| G5 · Расчёты | CSV, возвраты, начисления, источники трафика и отчёты | T29–T35 |
| G6 · Приёмка | Сквозные проверки 17 разделов, сравнение экранов и восстановление копии | T36–T41 |

Полный объём описан в [продуктовой спецификации](spec/Fandem-MVP/docs/01-product.md). Для первой версии выбран локальный режим с серверным имитатором. Реальные аккаунты, платежи и отправки на сторонние платформы вынесены в [отдельный пилот](spec/Fandem-MVP/docs/12-pilot.md).

## Начать разработку

Для проверки комплекта нужен **Node.js 24**. Из корня рабочей копии выполните одну команду.

```sh
node spec/Fandem-MVP/tools/verify.mjs
```

Скрипт сверяет контрольные суммы, сборку HTML, снимки, ссылки, роли и маршруты API, затем запускает 12 тестов демоисточника и контрольных примеров. Готовность приложения оценивается отдельно по [41 критерию](spec/Fandem-MVP/docs/11-traceability.md).

Разработку ведём по [единому заданию FD-001](spec/Fandem-MVP/Fandem-MVP.md) в ветке `feature/fandem-mvp`. В [AGENTS.md](AGENTS.md) описаны порядок работы и команды для Codex.

## Где искать детали

| Область | Материалы |
|---|---|
| Дизайн | [Компоненты и анимации](spec/Fandem-MVP/docs/02-design.md) · [Токены](spec/Fandem-MVP/design/tokens.json) · [Раскладки](spec/Fandem-MVP/design/interface.json) |
| Доступ | [Профили и разрешения](spec/Fandem-MVP/docs/03-access.md) · [Поведение при конфликтах](spec/Fandem-MVP/docs/06-behavior.md) |
| Архитектура | [React, NestJS и PostgreSQL](spec/Fandem-MVP/docs/04-architecture.md) · [Модель данных](spec/Fandem-MVP/docs/05-data.md) |
| API | [Правила взаимодействия](spec/Fandem-MVP/docs/07-api.md) · [OpenAPI 3.1](spec/Fandem-MVP/contracts/openapi.json) · [Имитатор](spec/Fandem-MVP/sandbox/adapter.mts) |
| Финансы | [Формулы и контрольные суммы](spec/Fandem-MVP/docs/08-metrics.md) · [Тестовые CSV](spec/Fandem-MVP/fixtures) |
| Выпуск | [Запуск и резервирование](spec/Fandem-MVP/docs/09-operations.md) · [Сценарии проверки](spec/Fandem-MVP/checks/cases.json) |

В коммиты, задачи и отчёты включайте только демонстрационные данные. Ключи, файлы сессий, переписка и выгрузки реальных пользователей должны оставаться вне репозитория.
