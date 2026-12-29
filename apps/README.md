# Приложения

## 1. Состав

| Приложение                        | Стек и команды                                                         |
| --------------------------------- | ---------------------------------------------------------------------- |
| [Amodu](amodu/README.md)          | Статическая главная amodu.ru. `npm run build:sites -- amodu`           |
| [Урывские](uryvskie/README.md)    | Веерная диаграмма семьи. Отдельный HTML-экспорт.                       |
| [Sift](sift/README.md)            | Анализ состава ПО. Python и SQLite.                                    |
| [Wave](wave/README.md)            | Видеорадио. HTML/CSS/JS + PHP/SQLite. `npm run build:sites -- wave`    |
| [Purpur](purpur/README.md)        | HTML/CSS/JS + PHP-обработчики. `npm run dev:sites`                     |
| [Stone Haus](stonehaus/README.md) | Три статические концепции. `npm run dev:sites`                         |
| [Memo](memo/README.md)            | React + PHP + MySQL. `npm run dev:memo`                                |
| [Mafia](mafia/README.md)          | Карточная игра по приглашениям. Python и SQLite.                       |
| [dune](dune/README.md)            | Стратегия на Арракисе. `npm run dev --workspace=@sandbox/dune`         |
| [Quarantine](relay-17/README.md)  | Браузерная игра на Canvas. `npm run dev --workspace=@sandbox/relay-17` |

## 2. Границы

Каждое приложение находится в `apps/<имя>` и владеет своим стеком, README, тестами и сборкой. Имя папки — короткое английское название в kebab-case. Приложения не импортируют приватный код друг друга.

Для JavaScript используется корневой npm workspace и единый `package-lock.json`. Старые исходники Memo изолированы в `legacy/` и не устанавливаются вместе с современным приложением. Для других языков используйте собственный инструмент и lockfile.

## 3. Новое приложение

Добавьте исходники, README с реальными командами и нужные проверки в CI. Артефакт публикации хранится отдельно, например в `dist/`. Настройте конкретный каталог в [Timeweb](../infra/timeweb/README.md) перед публикацией. Общий document root существующего Purpur не является папкой для произвольной сборки.
