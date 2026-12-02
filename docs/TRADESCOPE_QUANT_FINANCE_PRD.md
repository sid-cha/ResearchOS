# TradeScope quantitative finance PRD

**Branch** `feature/tradescope-predictive-intelligence` (PR #21)
**Prepared** November 30, 2026 (U.S. Eastern)

## Product decision

Add quantitative tools to the workflows where an analyst already asks the
question. Portfolio loss and allocation belong with watchlists and portfolio
research. Relative-value research belongs in Compare and Replay Lab. Option
valuation belongs in Stock Research. Curves and credit belong in Macro. Use
the existing pages and place model assumptions and diagnostics in disclosures.

The initial research workflow is **choose a portfolio → choose a historical
cutoff and risk horizon → compare historical and simulated loss → inspect the
sample and assumptions**. Keep observed history, hypothetical scenarios,
model prices and evaluated predictions visibly distinct. A watchlist must
become an explicit weighted portfolio before portfolio risk can be calculated.

| Current building block | Reuse and gap |
|---|---|
| Market Hub and Market Atlas | Existing Compare, Watchlists, ETF and date-aligned price views provide entry points. A portfolio needs explicit weights, return/FX convention, covered sessions and provenance. |
| Historical archive and Replay Lab | JSON/Parquet checksums, exchange sessions, action boundaries and cost-aware single-instrument replay provide a foundation. Daily multi-asset total-return alignment, borrow and portfolio execution are separate work. |
| Offline candle models | Reuse chronological fit/calibration/test conventions and matched benchmarks. Daily volatility or relative-value models use their own targets and data. |
| QuantCore | Reuse numerical contracts, C++/JS parity practice and benchmark harness. Keep the first implementations in Python and move measured hot paths only after numerical parity and end-to-end benchmarks. |
| FRED/ALFRED and market inputs | Use observation vintages for rates and macro. Existing options/futures exports are timestamped summaries. Contract valuation requires an actual chain, quotes, contract metadata, rates and dividends. |

[Branch feature inventory](../apps/tradescope/docs/PR21_FEATURES_AND_TEST_PLAN.md) ·
[Local research CLI](../apps/ml/market_research.py) · [Historical archive](../apps/ml/market_archive.py) ·
[QuantCore benchmark](../benchmarks/quant-core-v0.1.md)

## Core methods

### QF-01 · Historical VaR, expected shortfall and Monte Carlo

**Product location.** Portfolio Risk inside Markets, with comparisons against
cash/baseline allocations only when those returns are supplied. Later, save a
reproducible scenario to Investigations. Display the loss quantile, mean of
the worst tail, horizon, selected confidence, sample coverage, and a small
set of named shock scenarios.

**Method.** Define loss as `L = 1 − V(T)/V(0)`. VaR is the confidence quantile of
loss. ES averages the worst (1-c) probability mass, using fractional
weight at an empirical boundary when needed. First compare realized
historical windows with seeded joint-row bootstrap simulation. Resampling one
aligned date across all holdings preserves same-day co-movement. Independent
days lose serial clustering. Add a moving-block bootstrap and a stress library,
then compare a fitted multivariate model with fat tails. Gaussian/GBM can be a
transparent sensitivity model under stated drift, volatility and dependence.
Risk-neutral option-pricing paths and real-world P&L scenario paths serve
different purposes. More paths reduce simulation noise while parameter error
and missing crash regimes remain. Use antithetic or control variates for
appropriate estimators with a measured error-per-second gain.
[Glasserman, Monte Carlo Methods in Financial Engineering](https://link.springer.com/book/10.1007/978-0-387-21617-1) ·
[Basel Committee market risk framework](https://www.bis.org/basel_framework/chapter/MAR/33.htm)

**Required data and acceptance.** Aligned daily return vectors, explicit
weights, currency/FX convention, corporate-action and dividend treatment,
and a cutoff with versioned provenance. Compare known empirical quantiles
and fractional ES against fixtures. Verify same-seed reproducibility, a
constant-return scenario, cross-asset dependence preservation, disjoint
out-of-sample horizon evaluation, VaR exception rates and clustering, and
tail calibration with sufficient independent episodes. Publish tail sample
counts and stress sensitivity, including uncertainty from the input history.
Do not market this offline study as regulatory capital or a maximum-loss bound.
[Basel backtesting and P&L attribution framework](https://www.bis.org/committees/bcbs/basel-framework/standard/mar/32/inforce/2022-01-01/published/2019-12-15)

### QF-02 · Black–Scholes–Merton, implied volatility and binomial pricing

**Product location.** Stock Research → Options, starting with a
user-specified European payoff and a spot/volatility scenario grid. Add a
separate chain view after source acceptance.

**Method.** Start with dividend-yield-adjusted BSM for European calls and
puts. Display per-share theoretical value, contract multiplier and clearly
scaled delta, gamma, vega and theta. Invert price only within the discounted
European no-arbitrage bounds. Quote bid/mid/ask IV separately when the quote
is usable. Use a Cox–Ross–Rubinstein tree with exercise comparison at each
eligible node for American contracts. Model discrete dividends and settlement
rules when their inputs are verified. Fit an IV smile or surface only when
strikes/expiries support it, then check monotonicity and static arbitrage with
consistent forwards and discounts. A volatility surface describes pricing
inputs. It does not establish realized volatility or a probability of profit.
[Nobel Prize background on Black–Scholes–Merton](https://www.nobelprize.org/prizes/economic-sciences/1997/advanced-information/) ·
[Cox, Ross and Rubinstein, Option Pricing: A Simplified Approach](https://www.sciencedirect.com/science/article/pii/0304405X79900151)

**Required data and acceptance.** Point-in-time spot and option bid/ask,
timestamps, strike, expiration, exercise and settlement style, multiplier,
corporate-action adjustments, dated rates and dividend assumptions. Validate
the common no-dividend European fixture (spot 100, strike 100, one year,
5% continuously compounded rate, 20% vol gives a call near 10.4506), parity,
zero time/volatility limits, finite-difference Greeks, IV round trips and
bracket failure. Check tree convergence and early-exercise behavior
separately. Reject expired, crossed, stale and unsupported contracts.

### QF-03 · Factor attribution and portfolio construction

**Product location.** Market Atlas / Compare → Factor Exposure. Portfolio
Risk → Allocation comparison after risk inputs and factor provenance are
stable. Compare user weights against equal weight, minimum variance and
risk parity before offering a mean–variance frontier.

**Method.** Start with market beta and CAPM-style excess-return regression.
Then regress daily portfolio excess returns on sourced Fama–French market,
size, value, profitability and investment returns, with momentum as a
separately versioned series. Characteristic screens such as SEC quality
metrics are their own signals. They are not interchangeable with factor
return series. Report intercept, exposures, rolling stability, residual
risk, sample size, uncertainty and factor contributions. PCA is an
exploratory statistical decomposition. Fit it on training data, disclose
the scaling choice, and test loading stability before naming components.
[French Data Library, five factors](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library/f-f_5_factors_2x3.html) ·
[French Data Library, momentum factor](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library/det_mom_factor.html)

**Portfolio construction.** A Markowitz frontier solves constrained
mean–variance problems using expected returns and covariance. A random
weight cloud illustrates feasible allocations. Its outer envelope is a
sampled approximation. Calculate the actual constrained frontier separately.
Use covariance shrinkage, turnover and weight limits, and run sensitivity
tests on return assumptions. Risk parity equalizes chosen risk contributions
and volatility targeting scales ex-ante exposure. Simulate turnover, leverage
limits and drawdowns. Black–Litterman adds documented benchmark and view
confidence inputs. Kelly sizing and lump sum versus periodic investment are
scenario studies with explicit cash-flow assumptions and downside reporting.
[Markowitz, Portfolio Selection (1952), original paper](https://finance.martinsewell.com/capm/Markowitz1952.pdf)

**Required data and acceptance.** Common-session, same-currency total
returns for factor regression, matching risk-free and factor frequencies,
dated dataset snapshots and redistribution permissions, and portfolio holdings
with effective dates. Compare analytics with known synthetic exposures,
rank-deficient factors, zero-volatility assets, unavailable sessions and
near-singular covariance. Report robust uncertainty and held-out stability.
Compare allocations and exposures after costs and under perturbed estimates.

### QF-04 · Mean reversion and relative value

**Product location.** Compare → Spread Research, with Replay Lab for costed
paper results. Present an estimated spread, training period, hedge ratio,
stability and reversion confidence. Keep this independent of execution.

**Method.** Compare a transparent distance-based pairs baseline with an
Engle–Granger residual approach. Select candidates and estimate hedge ratios
inside each training fold. Correlation of returns measures co-movement and
does not establish a stationary price spread. An AR(1)/OU half-life is only
meaningful under a supported stable parameter regime. Refit rolling windows
without access to test data. Compare a Kalman filter after establishing a
static baseline. Store break/abstention conditions when the pair becomes
unstable or one leg loses coverage.
[Gatev, Goetzmann and Rouwenhorst, pairs research](https://www.nber.org/papers/w7032) ·
[Engle and Granger, co-integration and error correction](https://www.jstor.org/stable/1913236)

**Required data and acceptance.** Aligned, action-aware histories, realistic
delistings and membership, available short inventory, borrow rates, spreads,
commissions and fill assumptions on each leg. Test a stationary synthetic
spread, independent random walks, structural breaks and disappearing
liquidity. Set parameters on training data, use blocked/purged walk-forward
evaluation where outcomes overlap, compare no-trade and simple baselines, log
the number of strategy trials and expose multiple-testing and cost sensitivity.
[Bailey et al., The Probability of Backtest Overfitting](https://www.davidhbailey.com/dhbpapers/backtest-prob.pdf)

## Placement for the rest of the compilation

| Topics | Placement and implementation gate |
|---|---|
| Expected value, random walks, normal returns, fat tails, square-root scaling, simple/log returns, volatility drag, Sharpe, correlation and diversification | Calculation primitives and short methodology notes. State the frequency, return convention and assumptions. The square-root scaling rule requires variance that grows proportionally with time. Use empirical compounding for multi-session risk. |
| Brownian motion, GBM and Itô's rule | Scenario/valuation primitives and reference tests. Use GBM with a clearly stated price measure and assumptions. Variance reduction is a measured engineering task after estimator parity. |
| Linear regression, hypothesis testing, low volatility, value, momentum, Carhart and APT | Factor Exposure and research baselines. Keep explanatory, cross-sectional and forecasting targets distinct. Record all tuning trials and use dated fundamentals and membership to limit look-ahead and survivorship bias. |
| EWMA, GARCH/GJR, Markov chains, HMM and Kalman filtering | Risk and regime details. Compare simple realized/EWMA baselines before fitting GARCH/GJR to volatility. Estimate HMM states with past-only filtering during evaluation. Store transition probabilities and check state stability. Use Kalman filtering for a specific latent state such as a time-varying hedge ratio. [Bollerslev's ARCH glossary](https://public.econ.duke.edu/~boller/Papers/glossary_arch.pdf) · [Hamilton's regime-switching overview](https://econweb.ucsd.edu/~jhamilto/palgrav1.pdf) |
| Present value, yield curves, duration and convexity | Macro & Rates. Show Treasury par yields and sourced curve dates as observations. Bootstrap or source a zero curve for discounting. Add bond cash-flow schedules, day counts, DV01 and parallel/key-rate shocks with fixture validation. Term-premium estimates depend on the model. [New York Fed Treasury term premia](https://www.newyorkfed.org/research/data_indicators/term-premia-tabs) |
| Credit spreads, CDS and structured notes | Later research calculators. Align issuer/tenor/currency and benchmark, model risky cash flows separately, and disclose recovery, liquidity, counterparty and risk-premium assumptions. A spread divided by loss given default is a simplified implied intensity approximation. Add structured-note payoff, issuer credit, fees and option/bond decomposition once valuation inputs work. [Federal Reserve research on credit spreads](https://www.federalreserve.gov/econres/feds/credit-spreads-and-the-macroeconomy.htm) |
| Order book, market making, delta hedging, spread, inventory risk, adverse selection, market impact and execution schedules | Capture & Replay / execution research. Start with effective spread, quote age and markouts on entitled data. Add execution-cost studies after timestamped quotes, venue coverage, realistic latency and a fill model exist. Depth, queue position and passive fill quality need eligible depth/order feeds. Start with a reproducible TWAP/VWAP comparison before optimal scheduling. [Almgren and Chriss, Optimal Execution of Portfolio Transactions](https://www.smallake.kr/wp-content/uploads/2016/03/optliq.pdf) |

## Delivery order and release decisions

| Stage | Deliverable | Gate |
|---|---|---|
| 1 · Started in PR #21 | Offline historical VaR/ES and seeded joint-day bootstrap using supplied daily returns | Formula fixtures, deterministic reruns and insufficient-tail handling. Separate price-return, total-return and synthetic runs. |
| 2 · Initial card and adapter shipped | Watchlists risk card, dated IEX closes, aligned quality counts and downloadable scenario reports | Verify live feed and data rights. Total-return/FX variants, server-side scenario persistence, deterministic shocks and block bootstrap remain open. |
| 3 | Factor attribution, rolling exposure and comparison | Reference coefficients, continuity across revisions, date alignment and held-out stability. Only then add allocation experiments. |
| 4 | European options calculator plus supported chain ingestion | Pricing/Greek/IV parity, explicit style checks, entitlement acceptance and quote quality. American tree follows on its own gate. |
| 5 | Relative-value and volatility research in Replay Lab | Purged chronology, documented selection attempts, realistic costs, enough independent regimes and evidence for failure states. |
| 6 | Credit/fixed-income, richer execution and acceleration | Dated cash-flow/credit data or entitled venue depth. Promote CPU C++ or GPU only after reference parity and measured end-to-end benefit. |

## Local first slice

Run from the repository root with the existing
`apps/ml/requirements-market-research.txt` environment:

```sh
python apps/ml/market_research.py risk returns.json --as-of 2026-11-25 --horizon 5 --confidence 0.95 --paths 10000 --seed 42
```

The v1 JSON format contains `schemaVersion: 1`, `source`, `returnBasis`
(`price-return`, `total-return` or `synthetic`), `weights` keyed by asset,
and `observations` sorted by `session`. Each observation provides the same
complete asset keys in `returns` with decimal simple daily returns in one
currency. Weights are nonnegative and sum to one. The cutoff includes the
selected completed session. Supply consecutive exchange sessions and document
the price and FX basis. This CLI assumes continuity in supplied rows and
does not establish the original provider vintage.

The report includes historical overlapping-window and bootstrap VaR and ES,
input SHA-256, first/last session, horizon, observed sample counts, seed and
method limitations. Fixed weights are rebalanced daily at zero cost in both
scenarios. At least ten equivalent historical tail observations are required
for scores in the offline pilot. More simulation paths cannot fill a thin
historical tail, and overlapping windows do not imply independent evidence.
The web card adds a dated IEX adapter and downloadable report. The local
CLI remains available for independently sourced daily returns.

## Quant research tools built for PR #21

| Entry point | Current implementation |
|---|---|
| Events & Climate → Case Library or a captured event → Study market reaction | Fixed-clock event studies, including the separate SVB closure and Fed response. Uses XNYS scheduled closes and 1-, 5-, and 20-session horizons. Shows pre-event regression, historical placebo ranges, earlier same-group analogues, and related announcements. Fed, ENSO and WASDE examples carry their original source links. An optional user-supplied expectation must have a timestamp earlier than an exact official release. |
| Markets → Watchlists → Stress test or Portfolio risk | Historical price replays and manual shock vectors with per-holding contributions and a feasible reverse-stress multiple. Saved watchlists can seed equal weights. Portfolio risk adds an optional joint moving-block bootstrap while retaining the one-session block default. |
| Markets → Watchlists → Factor exposure or Allocation comparison | Market and sector ETF regression, rolling beta, HAC intervals and variance contributions. Daily French Data Library CSVs can be supplied for five factors plus optional momentum. That mode requests all-corporate-actions-adjusted prices and regresses excess returns using the supplied daily risk-free series. Ledoit–Wolf allocation compares current weights, equal weight, constrained minimum variance and risk parity. |
| Markets → Intraday → Replay Lab → Strategy Replay | Expanding up to 252 prior sessions to select one of three SMA rules per walk-forward fold. Reports gross, net and matched buy-and-hold drawdown, volatility and Sharpe with user-entered per-side costs. Independent research-trial records and Deflated Sharpe are future work. |
| Companies → Price → Compare tickers | EWMA versus Student-t GARCH on a chronological holdout. Engle–Granger pairs research estimates the hedge on training data and measures held-out spread performance after estimated two-leg costs and borrow. |
| Companies → Price → Options calculator | Manual European Black–Scholes–Merton and American CRR valuation, finite-difference Greeks, and optional bid/ask implied volatility. A quoted chain and volatility surface require an entitled data feed. |
| Markets → Macro → Rates and duration | Same-day FRED 2Y and 10Y constant-maturity quotes when available, plus manual fixed-coupon bond price, duration, DV01, convexity and shock repricing. The curve uses current FRED revisions. |

Run the local Node app with a Python environment that has
`apps/ml/requirements-market-research.txt` installed. If needed, set
`PORTFOLIO_RISK_PYTHON` in `apps/tradescope/.env` to that environment's
Python executable, then restart `npm start` from `apps/tradescope`.
Market studies read completed Alpaca IEX closes and rates use the existing
FRED connector. The manual stress and valuation calculations can run
locally with Python alone. Exported reports contain assumptions, coverage,
and input fingerprints. Provider entitlements and private inputs remain local.
