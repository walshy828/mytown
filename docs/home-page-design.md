# Home page: the front desk

Built 2026-12-22. Code: `web/src/app/page.tsx` and `components/home-five.tsx`, `home-week.tsx`, `latest-headlines.tsx`,
`learn-deck.tsx`, `pick-one.tsx`.

## The problem

One card of the Five filled the whole first screen, so this week's meetings and the headlines were several screens down, and
nothing invited a newcomer to learn how the town works.

## Questions Home answers, in order

1. What are the big issues, and where does each stand? The Southborough Five.
2. What is happening today and this week? This week.
3. What just happened? Latest headlines.
4. How does this town work? Get to know your town.
5. What might I miss, what is coming, how can I help, where do I look something up? Below.

## Options considered

| Option | For | Against |
|---|---|---|
| **A. Front desk** (built): the Five as a compact list, this week and headlines beside it, learning under them | All three on the first screen; each topic still says what happened last and what is next | Less detail per topic than the old cards |
| B. Newspaper: a lead story across the top, topics in a side column | Feels fresh each day | Whatever met last night outranks the town's biggest issues |
| C. Rotating carousel of the Five | Most visual | Hides four of five topics; poor on phones and with a keyboard |
| D. Tile dashboard, every section the same size | Easy to extend | Nothing leads, so a newcomer doesn't know where to start |

## Rules

- **First screen:** the Five, This week and Latest headlines. New sections go below the learning area.
- **Phones:** same order, stacked, with three jump buttons on top so the week and headlines are one tap away.
- **Laptops are short:** the `short:` variant (`globals.css`, wide and at most 820 px high) trims a line here and there.
- **Same facts as elsewhere:** the Five's Last / Next come from `getTopicCards`, as on `/topics`; nothing is written for Home.
- **Quiet weeks:** the day tiles grey out and "Dates to watch" (next dated steps of the top 25 topics) still says what is coming.

## Learning area

Six lessons: money, schools, Town Meeting, development, golf course, police. Each is a question, a two-sentence answer, a small
picture from the site's own data and one link. One opens per day by date, and a money word of the day sits beside it.

Next ideas: lessons for town assets, the capital plan and a board of the week; tie the lesson to the week (Town Meeting in
March, the tax rate in November); editors picking the lesson.
