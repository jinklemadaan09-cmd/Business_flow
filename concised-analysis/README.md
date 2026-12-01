# Concised Analysis

Sales review in the **Sales Tracker** Google Sheet, filled from the GR P&L dashboard data and updated every hour.

Code: [`gr-pnl-engine/ConcisedAnalysis.gs`](../gr-pnl-engine/ConcisedAnalysis.gs) (runs inside the GR PNL Engine).

![Sales Review layout](sales_review_preview.png)

## Tabs

| Tab | Content |
|---|---|
| Concised Analysis | Ten blocks, rebuilt on every update. Do not type here. |
| Targets | Monthly revenue target and GP % target per zone. The only inputs. |

## Blocks

| # | Block | Columns |
|---|---|---|
| 1 | Where we stand: month to date | Zone, Month Target, MTD Target, MTD Revenue, % Ach, Target Miss, GP, GP %, vs Last Month (same days), Status |
| 2 | Last week: goal vs achievement | Zone, Target, Revenue, % Ach, Target Miss, GP, GP %, GP % Target, vs Previous Week, Status |
| 3 | This week: goals | Zone, Week Target, Monthly Target, Done so far, Balance, Needed per Day, Month Balance, Needed per Working Day (month) |
| 4 | Action tracker points | Zone, Point, Value, Status |
| 5 | Action plan: where to work | Zone, Branch, Consignors to work on (drop, L), Gap, Action |
| 6 | The numbers (weekly meeting) | Bullets: revenue vs target and % with FTL/LTL split, run rate vs needed per working day, best day, stuck zones (weakest circles), biggest gap, working well, LTL yield vs benchmark |
| 7 | Last week's goals & achievements and this week's goals | Bullets: last week vs weekly goal, ongoing week vs same days last week, FTL/LTL change, coming week need vs best recent week |
| 8 | Zone gap (Rs Cr) | Zone, Month Target, Revenue so far, % Achieved, GAP against Target, Daily Asking Rate, Week Goal, By Whom, By When |
| 9 | Lost customers | Consignors with at least Rs 1 L last month and nothing this month: Zone, Branch, Consignor, Last Month Revenue, GRs, GP %, Last GR, Days since (top 30) |
| 10 | Negative GP consignors (MTD) | Zone, Branch, Consignor, MTD Revenue, MTD GP, GP %, GRs (top 30, worst first) |

## Definitions

| Item | Rule |
|---|---|
| Revenue | TOTAL FREIGHT |
| GP | TOTAL FREIGHT - TOTAL EXPENSE |
| Zone | BOOKING ZONE |
| Amounts | Rs Lacs |
| Week | Monday to Sunday |
| MTD | 1st of the month to the last day with data |
| Period target | Monthly target / days in month x days in the period |
| % Ach | Revenue / target for the same period |
| Target Miss | Target - Revenue (0 when achieved) |
| Status | Achieved >= 100%, Close >= 90%, Missed below 90% |
| Blank zone revenue target | TOTAL target split by each zone's revenue share of the last 3 full months |
| Blank GP % target | Zone's own GP % of the last 3 full months |
| Customer | CONSIGNOR |
| Working days (blocks 6-8) | Monday to Saturday |
| Run rate | MTD revenue / working days gone (blocks 4 and 6) |
| Needed per Working Day (month), block 3 | Month Balance / working days (Mon-Sat) left in the month |
| Daily Asking Rate | GAP / working days left in the month |
| Week Goal (block 8) | Daily Asking Rate x working days in the coming week (Mon-Sat, within the month) |
| Weekly goal (block 7) | Month target / days in month x 7 |
| Circle % | Zone target x the circle's share of the zone's revenue in the last 3 full months (no circle targets in the data yet) |
| Yield | LTL TOTAL FREIGHT / CWEIGHT and BASIC FREIGHT / CWEIGHT, against the last 2 full months |
| By Whom / By When | Typed by hand in block 8 and kept on every rebuild. The first time they are copied from the "Next Week Goal" tab. |

### Action tracker points (auto)
- Month pace: needed per day vs run rate, when the month is behind target.
- Zones that missed last week's target (below 90%).
- Zones whose GP % last week is more than 1 point below target.
- Top 3 customers whose last-week revenue fell most against their 4-week average.

### Action plan (auto, largest gap first, 15 rows)
- Branches in Missed or Close zones with the largest drop against their 4-week average, with the 4 consignors that dropped most in that branch.
- Customers with the largest drop against their 4-week average.
- Customers under 10% GP % (gap = GP at target - actual GP).

Customers and branches under Rs 2 Lacs in the 4-week window are left out. All limits are in `CA_` at the top of the code.

## Copies to other sheets (after every update)

| Sheet | What goes there |
|---|---|
| Sales Weekly/ Daily Tracker Sugam 2026 (huddle agenda) | Block 6 text in the notes cell of "The numbers" row, block 7 text in the notes cell of the goals row. One Word and good news stay manual. |
| Last week / this week sheet | Blocks 2 and 3, in tab "Sales Tracker - Weekly" |
| Action tracker sheet | Blocks 4, 5, 9 and 10, in tab "Sales Tracker - Actions" |

Ids, tabs and blocks are in `CA_.PUSH`. A blank id turns that copy off. If one copy fails, the others still run and **Update now** shows why.

## Setup (once)
1. The Google account that owns the GR PNL Engine needs **Editor** access to the Sales Tracker sheet and to the three sheets above.
2. Merge the PR. The `GR engine: sync` action sends the code to the engine.
3. Engine sheet > **GR PNL Engine > Concised Analysis > Turn on hourly update** (allow permissions).
4. The **Targets** tab starts with the Nov'26 zone targets (Rs Lacs): North 1,072, Gujarat West 545, South 435, West 412, East 163, North East 92, Nepal 31, Total 2,750. Source: PAN INDIA - Final Target 26-27.xlsx, tab NOV`26 Target, column Target Nov`26. Change the blue cells for a new month.

An hourly run is skipped when neither the engine data nor the date has changed. **Update now** rebuilds at once.

## Daily Plan vs Actual

Same Sales Tracker sheet, refreshed with Concised Analysis (every hour and on **Update now**).
Code: [`gr-pnl-engine/DailyPlanActual.gs`](../gr-pnl-engine/DailyPlanActual.gs).

![Daily Plan vs Actual layout](daily_plan_vs_actual_preview.png)

| Tab | Content |
|---|---|
| Daily Plan vs Actual | Month filter (ongoing month and last month only) and Date filter, then the zone wise table. All formulas, so a filter change updates at once. Do not type here. |
| Circle wise | Same, circle wise (each zone's circles, then its Zone total), with its own Month and Date filters. No Planned Target or Gap from Planned Target here: Status compares with the Daily Target. |
| Zone Circle Targets | Monthly target per zone and per circle (blue cells). A new month is filled in once: zones from the Targets tab, circles by their share of the zone in the 3 months before. Circle Sum / Check show if circles add up to the zone. |
| Daily Plan | Planned target per zone per date, typed the day before (blue cells): one row per date, one column per zone, TOTAL adds up. Grey rows are Sundays and holidays. Circles have no daily plan. |
| Holidays | Sundays of both months are listed by themselves. Type holidays (date and name) in the blue rows. |
| Daily Plan data | Hidden. Revenue by date, zone and circle, ongoing month and last month only. |

| Column | Rule |
|---|---|
| Monthly Target | Zone Circle Targets tab, for the month picked |
| MTD Achieved | Revenue from the 1st of the month to the date picked |
| Daily Target | Monthly Target / working days in the month |
| Planned Target | Daily Plan tab, for the date picked (zone rows only) |
| Achieved | Revenue on the date picked |
| Gap from Daily / Planned Target | Achieved - target (red when short, green when achieved) |
| Daily Asking Rate | (Monthly Target - MTD Achieved) / working days left after the date (red when above the Daily Target) |
| Status | Achieved when Achieved >= Planned Target; Daily Target when no plan is typed |
| Working days | Every day except Sundays and the Holidays tab |

Revenue = TOTAL FREIGHT, Rs Lacs. Zone = BOOKING ZONE, Circle = BOOKING CIRCLE. Head Office GRs are left out (dashboard rule).
Typed cells are kept: the input tabs are only rewritten when a month, zone or circle is missing, and typed values are carried over.
Each new day the filters move to the latest data day; a filter picked during the day stays until then.
