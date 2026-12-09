# Sandbox

Личный монорепозиторий [uryvskii-aleksei/sandbox](https://github.com/uryvskii-aleksei/sandbox) для независимых приложений и публикации на личном домене через виртуальный хостинг Timeweb.

## 1. Структура

| Каталог                                   | Назначение                                                    |
| ----------------------------------------- | ------------------------------------------------------------- |
| [apps/](apps/README.md)                   | Отдельные приложения со своим стеком и инструкциями           |
| [packages/](packages/README.md)           | Общий код, который действительно нужен нескольким приложениям |
| [infra/timeweb/](infra/timeweb/README.md) | SSH, адреса публикации и команды работы с Timeweb             |
| [.agents/](.agents/README.md)             | Общие skills, роли и хук форматирования                       |
| [docs/](docs/README.md)                   | Документация разработки и принятые технические решения        |
| [.github/](.github/README.md)             | GitHub Actions и шаблоны задач и PR                           |

В репозитории находятся Amodu, Sift, Wave, Purpur, Stone Haus, Memo, Quarantine и mafia. Исходники сайтов, история и документы перенесены из прежних проектов. [Состав и команды приложений](apps/README.md), [происхождение импорта](docs/imports/README.md).

## 2. Локальная подготовка

Нужны Git, Node.js 24+, npm и Python 3.10+ для проверок поставки. Для Timeweb нужны SSH и rsync, для GitHub CLI при его использовании — `gh`.

```bash
npm ci
npm run check
npm run doctor
```

`check` проверяет обвязку, синтаксис сайтов, перенесённые тесты, типы React и форматирование. `npm run build:sites` и `npm run build:memo` создают сборки. Для Memo на macOS запустите Docker Desktop и `npm run dev:memo`. Интеграционные проверки PHP/MySQL: `npm run test:memo`.

## 3. Агентская обвязка

[AGENTS.md](AGENTS.md) содержит общие правила. Skills и роли адаптированы из ContentAI-Frontend: рабочий цикл, владение рабочей папкой, планирование, проверка поведения, документация, упрощение решений и форматирование изменённых файлов. Корпоративные сервисы, пакеты и ограничения стека не перенесены.

Поддерживаются Codex, Claude Code и Cursor. Канонические инструкции находятся в `.agents/`, файлы сред ссылаются на них. GitHub подключён через официальный плагин, доступ аккаунта к репозиторию проверен. Настройка подключений описана в [GitHub](docs/github.md) и [Timeweb](infra/timeweb/README.md). Личные настройки IDE не входят в репозиторий.

```text
Исследуй варианты приложения и предложи решение без реализации.
Реализуй приложение в apps/<имя>.
Подготовь PR по issue #<номер> и дождись проверок.
Покажи план публикации <цель> на Timeweb.
```

Skills используют разрешения и границы задачи из правил репозитория. [Правила выполнения задач](AGENTS.md#scope-and-authority).

## 4. Разработка и публикация

В Sandbox завершённая реализация по умолчанию доходит до `main` через PR. Чтобы остановиться раньше, укажите нужный результат, например «оставь только локально» или «открой PR на ревью». [Правила разработки](docs/development.md).

Timeweb — обычный виртуальный хостинг с SSH/SFTP. Текущий технический домен и подключение записаны в [инструкции Timeweb](infra/timeweb/README.md). SSH, SFTP и передача через rsync проверены. Команда `npm run timeweb -- check` проверяет доступ к хостингу. [Реестр статических целей](infra/timeweb/targets.json) содержит три варианта Stonehaus. Для общей публикации Purpur и Stonehaus используются `npm run deploy:sites -- plan <purpur|stonehaus>` и `npm run deploy:sites -- publish <purpur|stonehaus> --apply`: они проверяют текущий main/CI, сохраняют прежние файлы и проверяют HTTPS. Memo имеет отдельную [процедуру PHP/MySQL](apps/memo/deployment.md).

GitHub Actions проверяет обвязку, сайты и Memo, включая PHP 8.2/8.4 с MySQL. Проверенный коммит `main` выпускается на [Memo](https://cj999935.tw1.ru/memo/) командой `npm run release:memo`. Workflow публикует артефакт, задание Timeweb забирает его по HTTPS и подтверждает результат. Обычный push в `main` выполняет только проверки. SSH-ключи и пароль MySQL остаются вне GitHub.
