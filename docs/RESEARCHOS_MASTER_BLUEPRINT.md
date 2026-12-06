# ResearchOS
## Master product, research & engineering blueprint
**Version 1.0 | 6 December 2026 | Working strategy for review**

A US-first computational finance and financial intelligence platform

**Purpose.** Consolidate TradeScope's existing functionality, the ResearchOS integration strategy, the quantitative finance roadmap, market microstructure and execution infrastructure into a single architecture and delivery plan. This is a design and product strategy, not a claim of commercial readiness or proven trading performance.

**Core decision.** Keep TradeScope as the flagship workstation. Organize research into domains; extract reusable engines behind stable interfaces; maintain one product experience and one evidence model. Do not create nine duplicate applications or rewrite the whole repository in C++.

**Reading guide.** Chapters 1–5 cover strategy and existing feature ownership; 6–15 cover research and system architecture; 16–22 cover engineering, delivery, business and operating gates. The final appendix provides a traceable source register. The Markdown edition contains the same content as the PDF and is suitable for importing into documentation platforms and AI coding workflows.

**Evidence convention:** E = documented existing implementation or pilot, not independently tested in this review; P = proposed; V = verification required before release. An E status never implies data rights, production readiness or predictive validity. The baseline is the merged PR #21 and selected repository documents, not an exhaustive audit of every commit or runtime environment.

# 01. Executive strategy and decisions
ResearchOS should become the infrastructure through which analysts discover, test, explain and eventually execute financial hypotheses. Its value proposition is not a collection of widgets or automated stock predictions. It is a traceable path from observed source evidence to a reproducible experiment, realistic execution assumptions and risk-aware decisions.

| Decision | Direction | Rationale |
|---|---|---|
| Corporate umbrella | ResearchOS Technologies (working name) | One coherent software and R&D strategy |
| Flagship product | TradeScope | Preserve current investment, navigation and user workflows |
| First paid offering | TradeScope Quant Workbench | Narrow event-to-execution research wedge |
| First market | US equities and ETFs | Existing IEX and SEC integrations; manageable scope |
| First depth feed | One licensed venue, historical MBO | Prove correctness before multi-venue expansion |
| Software architecture | Modular monorepo, incremental extraction | Reuse tested code; avoid distributed-system overhead |
| Trading capital | Separate future business | Distinct capital, risk, conflicts and legal obligations |

The core differentiator to test is an evidence-first event-to-execution workflow: join timestamped corporate and macro events to observed price, quote and depth behavior; formulate a hypothesis; replay the market; test costs and risk; export a reproducible result. Institutional teams may pay for reducing research integration and validation work. This is a market hypothesis, not a verified moat.

**Non-goals for the first release:** building a full Bloomberg replacement, covering every asset class, launching an exchange, managing customer capital, offering personalized recommendations, deploying autonomous trading agents, competing on nanosecond latency or purchasing full-market depth history.

**Success conditions:** a researcher can repeat an experiment from its manifest; data gaps and entitlements are visible; historical observations are distinguished from simulations and forecasts; at least five design partners evaluate the workflow; paid pilots are pursued only after customer and legal gates. No performance guarantee is implied.

# 02. US versus India: market and company strategy
The US offers a broad institutional market, mature capital markets infrastructure and access to equities, listed options, futures, fixed income and other instruments. India has a substantial quant and HFT sector with comparatively concentrated equity venues. US market fragmentation creates both demand for execution analytics and a much harder data integration problem.

| Dimension | United States | India |
|---|---|---|
| Equity structure | Multiple lit exchanges, ATSs and other off-exchange activity | NSE and BSE dominate exchange equity activity |
| Data engineering | Venue-specific direct feeds, SIP, entitlements and reconciliation | More concentrated exchange interfaces, still segment-specific |
| Competitors | Jane Street, HRT, Jump, Virtu; BMLL, Databento, FlexTrade | Graviton, Quadeye, AlphaGrep, NK Securities; uTrade, Symphony |
| Customer target | Boutique quant funds, prop desks, brokers, research teams | Prop desks, brokers, AIF/PMS firms and research teams |
| Cost profile | Higher US staffing and commercial data costs | Often lower staffing costs; exchange and data costs remain |
| Regulatory boundary | SEC/FINRA, CFTC/NFA and state rules depending on activity | SEBI, exchanges and applicable entity rules |

Cboe reported that off-exchange activity represented 50.6% of US consolidated equity volume in calendar 2025 [S5]. A Nasdaq displayed order book therefore cannot represent the entire US market. A consolidated quote or trade feed is also not equivalent to market-by-order history. Treat coverage as a first-class field, not a marketing footnote.

**Strategic entry:** US research software first; later support India through independent venue adapters, local calendars, identity schemes, licensing and regulatory reviews. Do not design US equities around a universal single order book. New asset classes have different matching rules, calendars, tick sizes, settlement conventions and rights.

| Business | Initial viability hypothesis | Gate |
|---|---|---|
| Research SaaS / private deployment | Highest fit with current platform | Paid problem validation and data license |
| Data and analytics API | Potential adjacent revenue | Redistribution/derived-data rights and reliability |
| Execution research vendor | Valuable after replay and TCA | Venue coverage, calibrated fill assumptions |
| Production OMS/EMS vendor | Later, complex enterprise sale | Broker integrations, reliability, legal review |
| Own-capital HFT | Separate long-term possibility | Capital, edge after costs, market access and authorization |
| External capital management | Later, separately assessed | Counsel, registrations/exemptions, fiduciary infrastructure |

# 03. Repository baseline and evidence audit
The repository is a monorepo, not yet one fully integrated multi-user product. The main README describes the Node workstation, legacy Java API, Next.js shell and optional Python service [S1]. PR #21 merged on 2 December 2026 (32 commits, 154 changed files, 8,426 additions, 702 deletions; merge commit 816a161754c85ea1a1e155a18b1d805eff0d7f85) [S2]. The PR feature inventory and finance PRD show more capability than the older feature inventory [S3, S4, S6].

| Existing component | Evidence / scope | Next gate |
|---|---|---|
| apps/tradescope | Node workstation, browser modules, source adapters, local research | Runtime smoke tests, feature catalog and UI parity |
| apps/api | Java 21 Spring Boot, JPA/Flyway, optional research snapshot bridge | Durable identities, revisions and workflow repositories |
| apps/web | Next.js shell and legacy company route | Same-origin API and tested workspace migration |
| apps/ml | Python FastAPI; research, risk, archive and models | Dependency reproducibility and offline model validation |
| engines/quant-core | C++ OHLCV CLI, parity checks, benchmark harness | Reference parity and measured native benefits |
| contracts/ | Predictive baseline and OHLCV JSON schemas | Canonical market-event, experiment and evidence contracts |
| PostgreSQL/pgvector | Legacy and source-aware metric snapshot tables | Schema migration, workspace isolation, audit |
| Redis | Declared local Compose service | Use only when a justified durable worker design exists |

**Important documentation discrepancy:** the root README and November integration strategy describe older random embeddings and fixed NL-to-DSL/similarity prototypes. PR #21 includes deterministic hashed retrieval, rule-based parsing and return-window similarity replacements in apps/ml/engine.py and main.py. These are not neural embeddings, production RAG or validated predictive models. Reconcile documentation with the current main branch after actual tests.

**Current environment:** Node 22.16+ on 8000; Python 3.10+ on 8001; Java 21 / Gradle 8.5 on 8080; Next.js on 3000; optional PostgreSQL 5432 and Redis 6379. Preserve .env and .local-data when migrating; never commit or share secrets. A static deployment does not provide streaming, local jobs or server APIs by itself.

# 04. Existing feature ownership matrix: Markets and companies
This is a migration map, not a removal list. Current navigation remains usable while ownership is clarified. Multiple workflows may call a shared engine; they should not implement independent formulas or copy historical data. Status E derives from repository inventories [S2–S4, S6].

| TradeScope feature | Owner / shared dependency | Migration / verification |
|---|---|---|
| Market Hub, ETF pulse, breadth, movers, sector cards | TradeScope / DataCore | Keep UI; session-aligned values and coverage |
| Stock Dashboard, symbol search, SEC issuer discovery | TradeScope / InstrumentMaster | Resolve stable identities and share classes |
| Compare, thematic ETF returns, Market Atlas | TradeScope / QuantCore | Preserve dated benchmark and aligned returns |
| Daily and intraday candles, volume, SMA/EMA | TradeScope / QuantCore | Canonical OHLCV; split, gaps and completed bars |
| Technical metric catalog (33 legacy definitions) | TradeScope / QuantCore | Central definitions, units, periods, availability |
| Financial metric catalog (32 legacy definitions) | TradeScope / DataCore | SEC filing provenance, fiscal mapping; unsupported stays null |
| Filing Reader and extractive summaries | TradeScope / KnowledgeCore | Source passages, accession IDs, citation fidelity |
| Company news, corporate events and precursors | TradeScope / KnowledgeCore | Classification and original publication timing |
| Screeners, ALL/ANY rules, saved criteria | TradeScope / SignalCore | Central rule versions; local/central parity |
| Company signals and alerts, cooldown and acknowledgement | TradeScope / SignalCore | Durable idempotent lifecycle and transactions |
| Watchlists, scheduled local monitoring | TradeScope / WorkflowCore | Migrate scoped repositories and worker leases |
| Live IEX, snapshot fallback and feed health | MarketLab / DataCore | Authentication and entitlement acceptance |
| Synthetic demo and historical IEX/SIP sample | MarketLab / ReplayCore | Source separation; capped sample not complete tape |
| Intraday capture and historical archive | MarketLab / DataCore | Checksum, corporate action and calendar controls |
| T+1–T+5 historical candle frequencies | QuantLab / QuantCore | Confidence intervals, abstention, walk-forward baseline |

Earlier pilots used ten monitored symbols and a capped 1,000-trade history response. Do not infer a full universe or complete tape from a registration feature. Source availability, entitlement and actual capture coverage are separate. Keep the existing Monitor's limited live rule flags honest: sparse observations cannot support cancellation or depth detectors without the appropriate data.

# 05. Existing feature ownership matrix: research operations and finance
| TradeScope feature | Domain / engine | Migration / verification |
|---|---|---|
| Quant Lab and saved runs, offline models | QuantLab / QuantCore | Reuse models; validate chronological splits |
| Historical outcome panel, volatility regimes, reliability | QuantLab / QuantCore | Distinguish descriptive frequencies and forecasts |
| Quote/trade features, imported futures/options summaries | QuantLab / DataCore | Direct chains/depth not established; coverage controls |
| Cost-aware SMA walk-forward replay | QuantLab / ReplayCore | Independent trials, fees, holdout and fills |
| EWMA vs Student-t GARCH; pairs research | QuantLab / QuantCore | Reference parity, regime and borrow sensitivity |
| Watchlist risk, VaR/ES and joint-day/block bootstrap | RiskLab / RiskCore | Price vs total return; tail adequacy and validation |
| Historical/manual/reverse stress tests | RiskLab / RiskCore | Scenario assumptions and per-position contributions |
| Factor exposure, beta, HAC intervals, French factors | PortfolioLab / QuantCore | Factor vintages, excess returns and coverage |
| Allocation comparison, shrinkage, risk parity | PortfolioLab / RiskCore | Constraints, out-of-sample cost and sensitivity |
| BSM, CRR and manual IV/Greeks calculator | DerivativesLab / PricingCore | Direct options chain and surface still pending |
| FRED rates, manual bonds, duration/DV01/convexity | DerivativesLab + MacroLab | Curve provenance and cash-flow conventions |
| Global events, crisis library, hurricane Ian, potash | MacroLab / KnowledgeCore | Source archive and fixed-clock event outcomes |
| Climate numeric, commodities, transmission and mechanism radar | MacroLab / KnowledgeCore | Explicit mechanisms, vintages, corroboration |
| USGS ShakeMap, hazard footprints, geographic/facility exposure | MacroLab / ExposureCore | Effective dates, verification and uncertainty |
| Entity graph, dynamic exposure, relationship verification | ResearchOps / KnowledgeCore | Evidence-backed edges; no assumed causal exposure |
| Corroboration cases, evidence ledger, investigations | ResearchOps / WorkflowCore | Immutable evidence, revisions, export and audit |
| Agent Desk, agent validation, prospective review and challenges | AgentLab / KnowledgeCore | Grounding, approval, abstention, evaluation |
| Source control, source monitor, review inbox and audit | ResearchOps / DataCore | Entitlements, reliable jobs, failure visibility |

**What changes for the user?** At first, little. A risk card stays under Watchlists, options under Company Research, and event investigations under Global Events. Later, the shared navigation adds a Quant Workbench for deeper experiments. UI routes expose contexts rather than duplicating records. ResearchOps is cross-cutting: every Lab uses the same case/evidence ledger. Previous product names such as SignalDock and Crisis & Climate Atlas remain concepts or workspace labels where useful, not independent services.

# 06. Umbrella taxonomy: products, disciplines and engines
Four layers must remain distinct. Business units own P&L and liability; products own customer workflows; research domains own methodology; engines own computation and data contracts. A product can expose multiple domains, and engines are reused across products.

| Layer | Proposed hierarchy |
|---|---|
| Corporate | ResearchOS Technologies; ResearchOS Labs; potential separately capitalized ResearchOS Capital |
| Products | TradeScope flagship; Quant Workbench add-on; institutional API/SDK; future Execution Suite |
| Domains | TradeScope Intelligence, QuantLab, MarketLab, RiskLab, PortfolioLab, DerivativesLab, MacroLab, AgentLab, ExecutionLab; shared ResearchOps |
| Engines | DataCore, InstrumentMaster, KnowledgeCore, SignalCore, QuantCore, MarketCore, ReplayCore, RiskCore, PricingCore, ExposureCore, WorkflowCore, ExecutionCore |

Names are working names; not all engines need separate deployable services. Initially, a module/package boundary is adequate. For example, a risk calculation may be a Python module exposing a versioned CLI/API until its workload justifies native extraction. A business division is not a repository directory. Avoid architecture-driven proliferation.

**Target navigation:** Markets; Companies; Events & Macro; Signals & Screens; Quant Workbench; Portfolios & Risk; Research Agents; Investigations; Data & Operations. The first five reuse existing pages or cross-links. Add a canonical instrument, case and experiment context to preserve navigation state. Migrate one route at a time with dark/light theme, responsive layout, keyboard focus, source labels and deep-link regression checks.

**Common workflow:** ingest source → normalize identity/time → register evidence → define hypothesis → choose dataset and cutoff → run deterministic experiment → evaluate uncertainty and costs → compare benchmarks → save investigation → publish a versioned report. Execution is a future gated continuation, not a default agent action.

# 07. Financial intelligence and macro research
**TradeScope Intelligence (E/P).** Fundamental research includes SEC companyfacts, financial statements, margins, cash flows, growth, trailing valuation and technical analysis. Extend to earnings/guidance, actual-versus-consensus, ownership and insider filings only with entitled, dated and parsed data. Use event extraction with accession, section and original publication links. Avoid treating an 8-K headline as proof of earnings surprise or price causality. Add peer cohorts, market capitalization, industry taxonomies, corporate actions and point-in-time constituents. Distinguish issuer from security and preserve fiscal periods and restatements.

**MacroLab (E/P).** Organize rates, inflation, employment, fiscal/monetary policy, regimes, economic surprises, commodities, trade, supply chains, geopolitical developments, disaster and climate data. Keep Crisis Atlas cases (2008, pandemic, potash/fertilizer, wildfire/insurance, snowpack/water and hurricane cases) as evidence-led case studies, not deterministic forecasts. Develop a transmission graph: hazard → facility/region → supply disruption → input cost → issuer exposure → market outcome. Edges require sources, time validity and confidence; unknown links remain unknown.

**Data & methods:** SEC EDGAR and companyfacts; FRED/ALFRED (observation vintages); official Fed, BLS, BEA, USDA WASDE, NOAA/NHC, NASA EONET and USGS where suitable; licensed consensus and news. Store occurrence, release, retrieval and revision time separately. For an event study use an event-time baseline, matched benchmark or regression, placebo comparisons, confidence intervals and 1/5/20-session outcomes. Account for overlapping announcements and non-trading hours. Observed benchmark-relative returns are descriptive, not proof of causation.

| Feature backlog | Acceptance |
|---|---|
| Corporate event and earnings archive | Source-linked event types; exact publication time or precision flag |
| Macro release calendar and vintages | Revisions reproducible; consensus timestamped or absent |
| Exposure graph | Verified effective-dated relationships and contradictory evidence |
| Historical analogue cohort | Transparent similarity and exclusions; no fabricated outcomes |
| Sector/peer intelligence | Sourced classification and as-of membership |
| Cross-asset event analysis | Synchronized clocks, benchmark and coverage disclosed |

# 08. QuantLab: scientific quantitative research
QuantLab is a research environment, not a signal marketing page. Reuse existing candle frequencies, walk-forward analysis, offline logistic/temperature-calibrated models, EWMA, GARCH, pairs and SMA strategy replay. Expand from observational baselines to reproducible cross-sectional and time-series experiments.

| Research family | Child methods and deliverables |
|---|---|
| Probability and statistics | Moments, quantiles, bootstrap, hypothesis tests, confidence intervals, Bayesian inference |
| Time series | Stationarity, ACF/PACF, AR/ARIMA, EWMA, GARCH/GJR, HMM, Kalman filtering |
| Alpha research | Momentum, mean reversion, value, quality, volatility, event features, factor combinations |
| Relative value | Cointegration, spread stationarity, hedge ratios, OU half-life, break detection |
| Machine learning | Logistic baseline, trees, calibration, feature attribution, drift, deep models later |
| Research design | Experiment registry, chronological splits, purging/embargo, multiple-testing controls |
| Simulation | Event-driven replay, cost sweeps, turnover, capacity, stress and parameter sensitivity |

**Protocol:** define target and hypothesis before testing; record source/feature availability and target horizon; split train/calibration/test by time; avoid leakage from corporate actions, revised macro data or same-window labels; select models on training only; use purged splits for overlapping horizons; compare unconditional, simple-rule and no-trade benchmarks; report Brier/log loss for probabilistic predictions, calibration curves, confidence intervals and independent sample counts. For trading simulations include gross/net returns, drawdown, volatility, annualized Sharpe with explicit convention, turnover, fees, spread, borrow and slippage. Keep all trial IDs to address selection bias; report failed experiments. No 20-sample rule establishes predictive reliability.

**Proposed milestones:** Q0 strengthen existing bar research; Q1 build a point-in-time dataset and experiment manifest; Q2 integrate replay and market microstructure features; Q3 test out-of-sample signal stability and execution sensitivity. GPU and ML complexity must outperform simple baselines in useful metrics. Never equate classification accuracy with profitable strategy execution.

# 09. MarketLab: order books and market microstructure
The market microstructure domain studies the formation of prices and liquidity. Distinguish a feed handler, book reconstructor, simulated matching engine and actual exchange matching engine. ResearchOS should initially build the first three for research, not operate a venue.

| Data abstraction | Meaning | Limitation |
|---|---|---|
| OHLCV | Aggregated time bars | No queue or intrabar sequence |
| Trades/quotes (L1) | Prints and top-of-book | No full displayed depth |
| Market-by-price (MBP) | Aggregated size by level | Individual order priority generally absent |
| Market-by-order (MBO) | Disseminated order IDs/actions | Venue-specific; hidden/non-displayed liquidity incomplete |
| Consolidated SIP | Consolidated quotes/trades | Not a full-depth cross-venue book |

**MarketCore design:** adapter decodes each venue's data into typed events. Maintain book by venue/instrument; use integer price ticks or fixed-scale prices and integer quantity; price-level maps plus ID index; FIFO queues only for venues/products that use price-time priority. Apply add, cancel, replace, execution, clear/reset, auction and status messages according to feed semantics. Preserve original event sequence, distinguish retransmission and duplicate events, flag gaps and recover from supported snapshot/replay paths. Never silently invent missing orders. Quote crossing may be legitimate across venues; apply venue-specific invariants and session rules.

**Research outputs:** spread, microprice, depth imbalance, order flow imbalance, cancellation/arrival rates, effective and realized spread, markouts, quote age, liquidity heatmap, queue estimates, adverse selection and short-horizon price response. Publish definitions (e.g. imbalance = (bid depth − ask depth)/(bid + ask depth) for selected depth). Handle locked/crossed markets, zero denominator and stale quotes. Multi-venue analysis requires synchronized data and venue-specific trading rules.

**Acceptance:** golden MBO fixture reconstructs exact expected state after every message; randomized tests preserve quantities; invalid IDs and sequence gaps surface errors; deterministic state hashes match repeated playback; compare a sample against authoritative venue snapshot if available. Benchmark event throughput, memory and p50/p99/p99.9 latency with reproducible hardware and dataset details. Set targets after measuring baseline, not by claiming microseconds in advance.

# 10. ReplayCore and simulated execution
Historical replay reconstructs observed exchange events; a simulated matching engine processes hypothetical orders. They share data types but remain separate state spaces. The counterfactual simulator must not write simulated fills into the historical book or market-data archive. Replay clock is event-time driven; wall-clock speed is a presentation option.

**Pipeline:** immutable raw capture → normalized ordered events → checkpoint → deterministic reconstructor → observable market state → strategy callback → simulated OMS and risk gate → venue fill model → execution report → portfolio ledger and analytics.

| Simulator capability | Required behavior |
|---|---|
| Clock | Pause, seek via checkpoint, step, replay; no future information |
| Order types | Marketable/limit initially; cancel/replace; partial fill; later TIF and auctions |
| Fill model | Explicit queue assumption, latency and venue rule; conservative passive fills |
| Costs | Commissions, exchange fees/rebates, spread, slippage, borrow and financing where relevant |
| Market impact | No-impact baseline for small hypothetical orders; sensitivity model for capacity |
| Ledger | Cash, inventory, realized/unrealized P&L, fees and corporate actions |
| Outputs | Fill ratios, execution shortfall, markouts, exposure, sensitivity and reproducibility report |

**Testing:** empty market, one-sided book, crossed synthetic orders, cancel race, partial execution, price protection, stale data, market halt, event gap, latency change and session boundary. Synthetic tests validate invariants, not actual fill probabilities. Replay of one venue does not predict fills routed elsewhere. Queue simulation is an estimate; hidden liquidity, participant reactions, routing and impact limit counterfactual accuracy.

**Transaction cost analysis (TCA):** compare arrival price, decision price, execution VWAP and market VWAP where entitled; calculate signed implementation shortfall, effective spread and subsequent markouts using consistent side conventions and timestamps. Evaluate TWAP and VWAP baseline schedules before optimal-control methods. Later compare an Almgren–Chriss model and inventory-aware execution under explicit assumptions. Avoid optimizing a strategy on its final test set.

# 11. RiskLab and PortfolioLab
RiskLab quantifies financial and operational exposure; PortfolioLab constructs and evaluates allocations. Existing historical VaR/ES, joint-day and moving-block bootstrap, stress scenarios, beta and factor exposure, constrained minimum variance and risk parity should be reused, not reimplemented. A watchlist must be converted to an explicitly weighted portfolio with dated holdings before risk is meaningful.

| Domain | Research / features |
|---|---|
| Market risk | Historical VaR, ES, volatility, drawdown, sensitivity, Monte Carlo |
| Dependence and tail risk | Covariance shrinkage, joint bootstrap, blocks, copulas later |
| Liquidity and stress | Historical shocks, manual vectors, reverse stress, liquidity-adjusted risk |
| Credit / counterparty | Spread risk, exposure, default/recovery scenarios, later collateral |
| Portfolio attribution | Factor regressions, rolling beta, residuals, sector contributions, P&L attribution |
| Allocation | Equal weight, minimum variance, risk parity, constrained mean variance, Black–Litterman later |
| Systematic portfolios | Rebalance schedule, costs, turnover, leverage/short limits, cash, tax assumptions |
| Model risk | Calibration, independent verification, change approval, drift, failure boundaries |

Define loss as 1 − terminal portfolio value / initial value; VaR is a quantile of loss, ES is mean tail loss with a documented empirical-boundary convention. Historical overlapping windows are dependent. Report effective tail sample counts and abstain when thin. Joint resampling preserves same-day cross-asset dependence; moving blocks partly preserve serial dependence. More simulation paths do not create more independent historical evidence. Stress results are hypothetical, not a maximum loss or regulatory capital estimate.

**Portfolio acceptance:** common-session, same-currency, corporate-action-aware returns; price/total-return basis and FX declared; weights sum to one under initial long-only mode; benchmark and risk-free data match frequency and vintage. Test constant returns, known quantiles, singular covariance, missing prices, extreme shocks, known factor coefficients, leverage constraints and transaction costs. Evaluate VaR exceptions and out-of-sample allocation stability. Keep risk-neutral option pricing separate from real-world risk forecasts.

# 12. DerivativesLab and computational financial engineering
This domain starts from the manual calculators already present in TradeScope: European Black–Scholes–Merton, American Cox–Ross–Rubinstein, finite-difference Greeks, IV inversion and fixed-coupon bond risk. Existing imported derivative summaries are not direct real-time options or futures integrations.

| Research area | Child modules / implementation |
|---|---|
| Options | BSM, CRR, payoff, Greeks, IV, dividends, settlement and multipliers |
| Volatility | Smile and surface, forwards, static arbitrage checks, realized vs implied |
| Futures | Contract specifications, roll schedules, basis, curves, expiry, margins |
| Fixed income | Cash flows, zero curves, discounting, duration, DV01, convexity, key rates |
| Credit | Credit spreads, recovery, CDS and default intensity with assumptions |
| Structured products | Bond/option decomposition, payoff, issuer credit and fees |
| Stochastic pricing | Brownian motion, Ito calculus, GBM, Monte Carlo, PDE/finite differences |
| Optimization | Convex optimization, hedging, calibration and variance reduction |

**Numerical validation:** common European call fixture S=100, K=100, T=1 year, r=5% continuously compounded, volatility=20%, dividend yield=0 yields approximately 10.4506; verify put-call parity, monotonicity, boundaries, IV roundtrip, finite-difference sensitivities and tree convergence. For American options validate exercise decisions and dividend effects. For curve models validate day count, calendar and compounding; par yields are not zero-coupon rates. Reject stale, crossed or expired contracts and unsupported settlement types.

**GPU roadmap:** prototype in NumPy/SciPy first; reference test CPU results, error and precision. Batch independent paths and contracts on CUDA only when data transfer and launch overhead are amortized. Compare accuracy per second and total elapsed time. Use deterministic seeds where possible and document floating-point differences. GPUs are not the default for per-event order-book updates.

# 13. AgentLab and ResearchOps
The Agent Desk, prospective reviews, saved runs, validation and challenges already exist as pilots. The future agent system should orchestrate research, not directly place orders. Agents propose hypotheses, retrieve evidence, generate bounded analysis code, execute in sandboxed workers and return structured results for review.

| Agent role | Allowed output | Validation / boundary |
|---|---|---|
| Source collector | Source references and typed facts | Entitlements, timestamp and source identity |
| Hypothesis researcher | Explicit hypothesis and experimental design | Prior-art and baseline comparison |
| Quant coding agent | Code patch or sandbox experiment | Tests, dependency allowlist, no secrets |
| Evidence verifier | Citation and claim reconciliation | Check original sources, contradictory evidence |
| Adversarial reviewer | Leakage, overfitting and causal critique | Independent test split and trial record |
| Risk reviewer | Assumptions, exposure and stress findings | Deterministic calculators and approval |
| Report agent | Reproducible research report | Manifest, citations, uncertainty and human review |

**Control plane:** state machine DRAFT → EVIDENCE_READY → EXPERIMENT_APPROVED → RUNNING → VALIDATING → REVIEW_REQUIRED → APPROVED/REJECTED. FAILED and ABSTAINED are explicit states. Agents cannot grant themselves access, edit approved evidence, bypass risk, deploy code or route live orders. Store prompt/model/tool versions, input hashes, outputs, approval and errors. Untrusted filings/news may contain instructions; treat all retrieved text as data, isolate tools, limit network, redact secrets and test injection resistance. Research code executes with time, memory, CPU and filesystem limits.

**KnowledgeCore:** deterministic hashing remains a useful baseline but not semantic retrieval. Add document segmentation, metadata, retrieval evaluation, embedding models and optional reranking after a reference QA corpus exists. Keep source passages and chunk hashes; evaluate citation accuracy, retrieval recall, abstention and contradiction handling. Use pgvector only if demonstrated useful. Preserve ResearchOps investigations, entity graphs, evidence ledger and source monitoring as common services.

# 14. ExecutionLab and future HFT infrastructure
Do not confuse the simulated order book with order management or an exchange. Production ExecutionLab comes after research simulation and legal authorization. Initially deliver a simulated order state machine, paper broker adapter and transaction-cost analytics. Keep live connectors disabled by default and separate credentials/environments.

| Module | Responsibilities |
|---|---|
| OMS | Order IDs, request validation, lifecycle, idempotency, positions and audit |
| EMS | Execution schedules, venue selection, child orders, fill feedback |
| RiskCore | Pre-trade credit/notional, position, price, throttle and stale-data limits |
| Gateway | Broker/venue adapter, sequencing, heartbeats, reconnect and reconciliation |
| MarketCore | Feed handler, displayed order book, data gap recovery |
| Control | Kill switch, cancel-all where supported, manual approval, supervision |
| Post-trade | Execution reports, cash/position reconciliation, reporting and TCA |

Order state: NEW → PENDING_ACK → WORKING → PARTIALLY_FILLED → FILLED; alternative states REJECTED, PENDING_CANCEL, CANCELED, EXPIRED, UNKNOWN. Modify/cancel races must reconcile with authoritative broker/venue reports. Do not assume an order is canceled before acknowledgement; prevent duplicate submission after uncertain transport failure. Record source timestamps and durable idempotency keys. Fail closed on unavailable risk limits, stale data or unknown session health.

**Low latency:** begin single-threaded deterministic C++ on commodity CPU. Profile allocations, cache misses, branch prediction, contention and serialization. Move to pinned cores, NUMA-aware placement, SPSC queues, preallocation, native binary protocols and bare-metal deployment only where measurements justify. FIX may suit institutional workflows; actual venue protocols vary. Direct market access and co-location are commercial arrangements, not a developer API entitlement. FPGA/kernel bypass are later specialized investments. No LLM or database call belongs in a latency-critical decision loop.

**Production gate:** validated broker agreement, data rights, operational staff, monitoring, incident and disaster recovery drills, risk controls, kill switch tests, market access compliance review and independent reconciliation. HFT strategy R&D (market making, statistical arbitrage, inventory control, cross-venue pricing) is a separate research program. No manipulative strategies, spoofing, layering, wash trades or misuse of nonpublic information.

# 15. DataCore: sources, contracts and storage
DataCore is the most important shared foundation. Preserve immutable source observations and revisions, not just latest values. Every feature and research result must carry an availability state, coverage, data source and as-of time. Research should be reproducible even when the latest vendor series differs.

| Source / provider | Initial role | Gate |
|---|---|---|
| Alpaca IEX / entitled SIP | Existing trades, quotes and bars | Authentication, feed rights and actual coverage |
| Nasdaq TotalView-ITCH | One venue's displayed order-level history | Dataset and permitted use [S7] |
| Databento | Candidate normalized MBO and historical vendor | Quote, schema, venue, rights and redistribution |
| NYSE TAQ, CME DataMine | Later venue and futures data | Entitlement, message semantics and cost |
| SEC EDGAR | Filings, XBRL, issuers | Fair-access practices, correct fiscal period |
| FRED / ALFRED | Economic series and revisions | Vintage and observation-date integrity |
| NOAA, USGS, NASA, USDA | Hazard and commodity evidence | Source timing, geometry and license review |
| Licensed news/consensus/ownership | Later intelligence enrichment | Point-in-time data, terms and commercial rights |

**Canonical event fields:** schema_version, source_id, dataset_id, venue_id, instrument_id, source_instrument_id, event_type, event_id, sequence, event_ts_utc, receive_ts_utc, known_at_utc, timestamp_precision, price_int, price_scale, quantity, side, order_id (if provided), action, session_id, raw_payload_hash, quality_flags. Source-specific raw fields are retained. Do not fabricate missing sequence or order IDs. Use UTC internally and explicit exchange calendars/timezones at presentation.

**Other contracts:** instrument/issuer/aliases (effective dates and provider namespace); dated metric (value/null, unit, formula, period, source, availability); evidence revision (source ID, citation, original publication/observed times, content hash); research experiment (code commit, data manifest, feature and model versions, seed, cutoff, parameters, metrics); simulation order/execution; portfolio holding; alert/rule; audit event. Store schema version and backward-compatible migrations. Monetary values use fixed precision; statistical estimates may use floating point with tested tolerances.

**Storage tiers:** private raw objects and immutable Parquet in local disk/S3-compatible storage; DuckDB/Polars for research queries; PostgreSQL for transactional workflows, identities and metadata; optional pgvector for retrieval. Partition by dataset/date/venue, track checksums, schema evolution, retention and dataset license. Consider ClickHouse only if measured query throughput needs it. Encrypt and scope objects; maintain backup and restore tests.

# 16. Technology architecture and interfaces
Prefer a modular monorepo to premature microservices. Keep Node's working adapters and browser pages while Java owns durable business state after parity. C++ owns measured compute hotspots, Python owns research prototypes and model services. The current Next shell is the eventual unified frontend, not the current TradeScope implementation.

| Layer | Technology and responsibility |
|---|---|
| Current UI | HTML/CSS/JS modules in TradeScope; preserve routes and theme |
| Future UI | Next.js/React/TypeScript, chart library; same-origin APIs |
| Current BFF | Node 22, ESM, SSE, provider adapters and local workflows |
| Durable application | Java 21, Spring Boot, JPA, Flyway, PostgreSQL |
| Research runtime | Python 3.10+, FastAPI, NumPy, SciPy, pandas/Polars, PyArrow, statsmodels/scikit-learn as justified |
| Native engines | C++20/23, CMake, CTest; existing CLI bridge then stable library or worker |
| GPU | CUDA/C++ and optional CuPy/PyTorch for measured batched research |
| Data | Parquet, Arrow, DuckDB, PostgreSQL; S3-compatible object storage later |
| Contracts | JSON Schema/OpenAPI for control; typed binary/Arrow for bulk data where justified |
| Security | OIDC, RBAC, TLS, secret manager, least privilege, audit and data entitlement checks |
| Observability | Structured logs, OpenTelemetry, Prometheus/Grafana as scale warrants |
| CI/CD | GitHub Actions, pinned dependencies, tests, reproducible artifacts, staged release |

**Interaction topology:** browser → Node BFF during transition → Python research workers / C++ CLI and data providers; optional private Java research bridge → PostgreSQL. Target same-origin Next gateway → versioned control APIs → durable workflow repository and job runner → native/Python engines → immutable dataset store. Streaming data and computation stay separate from synchronous UI requests. API/CLI failures return explicit unavailable states rather than synthetic substitutes.

**Proposed endpoints:** GET /v1/instruments; GET /v1/market/events?dataset&cutoff; GET /v1/books/snapshot; POST /v1/experiments; GET /v1/experiments/{id}; POST /v1/replays; POST /v1/risk/runs; GET /v1/evidence/{id}/revisions; POST /v1/cases. Versioned input/output, idempotency keys on mutations, authorization by workspace, pagination and bounded query limits. Long-running jobs use a run ID and persisted state rather than blocking the HTTP request.

# 17. Repository structure and incremental migration
Retain existing paths and add modules only as their boundaries stabilize. Proposed paths below are a target, not a claim that the directories already exist.

```text
ResearchOS/
  apps/tradescope/          # E: flagship Node workstation
  apps/api/                 # E: Java durable service candidate
  apps/web/                 # E: Next shell
  apps/ml/                  # E: Python research and models
  engines/quant-core/       # E: native OHLCV/statistics
  engines/market-core/      # P: venue book reconstruction
  engines/replay-core/      # P: deterministic simulation
  engines/execution-core/   # P: later paper/live gateway
  contracts/market-data/    # E/P: extend existing contracts
  contracts/research/       # P: experiment and evidence schemas
  research/                 # P: versioned notebooks and papers
  benchmarks/               # E/P: reproducible performance
  docs/                     # E/P: ADRs, PRDs, test and runbooks
```

Follow existing integration strategy [S4]: M1 shared identities/evidence, M2 central immutable evidence and identity repositories, M3 shared analyst workflows, M4 durable background execution, M5 unified frontend, M6 verified exposures/evaluated scenarios. These are dependency gates. Reconcile their actual completion in Sprint 9; do not assert all are shipped.

**Cutover playbook:** export local JSON and dataset manifests; back up .local-data and secrets separately; import into staging transaction with schema version, IDs, owner, hash and timestamps; repeat import to prove idempotence; compare local and central reads/writes against fixtures; switch one domain's repository; disable old writer; reconcile any post-cutover writes before rollback. A failed central write must not silently create a local competing record. Use migration logs and read-only legacy exports.

**Semantic parity:** legacy gross margin may be a fraction while the TradeScope catalog uses percent. Use explicit conversion only when formula, issuer, periods and scope agree. Preserve original records; test units. Stable internal instrument ID should be linked to US_EQUITY:<symbol> compatibility keys, sourced CIK (issuer, not security), provider IDs and time-effective aliases. Do not collapse share classes or reuse a delisted ticker's history.

# 18. Verification, security and production readiness
Every implementation has four independent gates: code behavior; data access and rights; scientific evidence; operational and legal readiness. Passing a fixture is not proof of provider authentication or prediction quality. Document unavailable inputs and source-specific failures.

| Test family | Release gate |
|---|---|
| Unit and parity | C++/JS/Python reference agreement, integer book invariants, numerical tolerances |
| Provider | Real credential/entitlement smoke test, missing keys, empty days, stale data and quotas |
| Chronology | Early close, holidays, DST, timestamp precision, revised data, no look-ahead |
| Integration | Node/Python/Java ports, API contracts, SSE reconnect, storage failures |
| UI | Navigation, deep links, mobile/desktop, theme, keyboard, source/availability labels |
| Migration | Counts/hashes, repeat import, ownership, rollback, two-workspace isolation |
| Research | Frozen train/test, reference benchmarks, calibration, costs, failed trials |
| Simulation | Gap recovery, queue assumptions, deterministic hash, fill and cash ledger |
| Security | Secret scan, authz, SSRF/URL allowlist, CSP, dependency scanning, sandbox controls |
| Operations | Restore test, bounded jobs, retries, alerts, incident runbook, reconciliation |

**Performance plan:** establish datasets and hardware profiles; measure end-to-end latency from ingest to book and output, p50/p95/p99/p99.9, throughput, peak RSS, allocation rate and disk IO. Compare C++ and JS fairly with identical workload and warmup. Profile rather than assume native is faster; include CLI process overhead. GPU compare total elapsed time and numerical error. Build failure budgets and service objectives from pilot requirements; do not advertise unsupported production guarantees.

**Release packaging:** local research mode is first-class. Hosted mode requires authenticated workspaces, entitlements, server-owned secrets, encrypted backups and durable workers. Static Vercel frontend is not sufficient for always-on streaming/schedules; use an appropriate long-lived backend and deployment only after a threat model. Log metadata, not raw sensitive customer data. Provide an export/delete/retention process consistent with licenses. No live broker access in beta.

# 19. Sprint 9–14: next 90 days
This proposed sequence starts after the merged PR #21 baseline. Dates are indicative for a part-time founder and depend on authorization, available time and data access. Scope may be reduced; do not sacrifice acceptance criteria to meet an arbitrary calendar.

| Sprint | Priority deliverable | Concrete acceptance criteria |
|---|---|---|
| 9 / weeks 1–2 | Baseline + feature registry | Fresh clone, pinned commit, Node build/test/static, Python tests, CMake/CTest and parity; manual smoke; record failures and owners |
| 10 / weeks 3–4 | Data contracts + manifests | Instrument, MBO and experiment schema; sample dataset with checksum and rights; deterministic import, invalid-event rejection |
| 11 / weeks 5–6 | Quant Workbench foundation | Existing runs exposed with versioned manifests; holdout and benchmark report; docs reconcile PR #21 |
| 12 / weeks 7–8 | MarketCore v0.1 | One venue MBO reconstructor; golden and randomized tests; gap flags; state hash and measured benchmark |
| 13 / weeks 9–10 | ReplayCore v0.1 | Event clock, checkpoints, simulated orders, conservative fills, costs, ledger and repeated run parity |
| 14 / weeks 11–13 | Workbench vertical slice | One event-to-execution workflow; UI source states; private evaluation and feedback; no live routing |

**Sprint 9 execution checklist:** freeze baseline commit; run `npm ci`, `npm test`, `npm run build:static` under apps/tradescope; run CMake configure/build and `ctest --test-dir engines/quant-core/build --output-on-failure`; run native parity as CI specifies; install pinned Python requirements and execute actual discovered test commands; Java Gradle tests where applicable; inspect PR #21 acceptance matrix with no keys and with entitled keys. Record environment, commit, output and known failure, never claim a test passed without running it. Inventory route-to-feature and engine ownership; write ADRs for modularization, immutable data, engine bridge and local/hosted storage.

**First vertical slice:** choose one instrument (e.g. AAPL), one venue, three to five full sessions of entitled data and one precisely timestamped event if coverage permits. Reconstruct depth, calculate spread/imbalance, test an explicitly stated hypothesis on a separate held-out sample, run a small hypothetical order with multiple latency/cost assumptions, export manifest/evidence and diagnostics. Do not call this statistically reliable alpha on a tiny sample.

# 20. Master backlog and twelve-month roadmap
The backlog below consolidates priorities; split these epics into issue-level stories after audit. IDs are proposed, not existing GitHub issue IDs. P0 is first vertical slice, P1 is institutional beta, P2 is longer-term expansion. Each epic needs a named owner, dependencies, fixture and release evidence.

| ID / priority | Epic | Dependency / done gate |
|---|---|---|
| RSO-01 P0 | Main build & feature catalog | PR baseline; reproducible tests and navigation inventory |
| RSO-02 P0 | Instrument & event contracts | Versioned identities; schema and cutoff tests |
| RSO-03 P0 | Source entitlements & sample MBO | Written permitted-use decision, checksums and gaps |
| RSO-04 P0 | Existing QuantCore & models | Parity, reproducible experiment reports and benchmarks |
| RSO-05 P0 | Native book reconstruction | Golden MBO, state hash, missing event recovery |
| RSO-06 P0 | Market replay and fill model | No look-ahead; simulated ledger and fee sensitivity |
| RSO-07 P0 | Quant Workbench UI | Existing TradeScope routes preserved; export evidence |
| RSO-08 P0 | Customer discovery | 15–20 interviews, five pilot candidates (targets) |
| RSO-09 P1 | Durable evidence & workflow storage | M2/M3 import parity, authorization, immutable revisions |
| RSO-10 P1 | Central job/schedule/outbox | M4 lease, retry and idempotency checks |
| RSO-11 P1 | Risk & portfolio expansion | Total return, FX, tail adequacy, cost-aware allocation |
| RSO-12 P1 | Agent evidence evaluation | Citation corpus, sandbox, review and abstention |
| RSO-13 P1 | Macro and exposure expansion | Vintages, verified edges, cohort and release timestamps |
| RSO-14 P1 | Multi-venue microstructure & TCA | Additional licensed feeds, alignment, cost diagnostics |
| RSO-15 P2 | Direct options/futures chain | Contract metadata, entitlement, pricing/IV parity |
| RSO-16 P2 | Unified hosted UI | M5 browser parity, auth and same-origin gateway |
| RSO-17 P2 | Paper OMS/EMS | State machine, risk, reconciliation and simulated gateway |
| RSO-18 P2 | GPU optimization & native acceleration | Measured workload, accuracy parity and speed benefit |
| RSO-19 P2 | Production execution / capital | Separate legal, operational and financial go/no-go |

**2027 checkpoints:** Q1 baseline, DataCore, MBO and replay prototype; Q2 event-driven quant workbench, durable experiment records, first paid pilot target; Q3 multi-venue/TCA, risk and verified evidence, repeatable workflow; Q4 paper OMS, enterprise controls and product hardening. Later: additional asset classes, institutional execution services, independent proprietary capital entity if evidence supports it. Progress is governed by dependencies, not promise dates.

# 21. Commercial strategy, pricing and capital
Start with a narrow product and customer discovery, not a broad retail terminal. Interview boutique prop firms, small quant asset managers, execution consultants and university finance labs. Ask about last research project, current data costs, time spent joining datasets, validation failures, fill-model limitations and what they purchased previously. Show a real workflow, ask for sample requirements and permission to evaluate with non-sensitive data. Large incumbents build internally; they are benchmarks rather than ideal first customers.

| Competitive benchmark | Lesson |
|---|---|
| Bloomberg, FactSet, AlphaSense | Broad data and research; avoid breadth competition initially |
| QuantConnect, QuantRocket | Mature strategy tools; differentiate on evidence and microstructure |
| BMLL, OneTick, Bookmap | Order-level analytics and replay are established categories |
| Databento, dxFeed | Data infrastructure can be supplier, competitor or partner |
| FlexTrade, Trading Technologies | Enterprise execution and reliability expectations |
| Jane Street, HRT, Jump, Citadel Securities | Capital and expertise required for proprietary trading |

| Pricing hypothesis | Illustrative price (USD) |
|---|---|
| TradeScope retail / professional | $25 / $99 per month |
| Quant Workbench | $199–499 per month |
| Research team | $1,000–3,000 per month |
| Institutional API or private pilot | $25,000–150,000 annual contract equivalent |
| Private deployment | Custom, with data and support costs |

These are hypotheses, not verified market prices. Separate exchange entitlement fees and permitted data use. Test paid pilots, time saved, reproducibility, cost visibility, usage retention, implementation effort and gross margin. Example: 20 contracts at $50k annually produce $1m ARR before costs; this is arithmetic, not a forecast. Prioritize five design partners and one paid workflow rather than feature counts.

**Budget scenarios:** founder-led prototype $3k–15k; private beta $15k–50k; small commercial team $150k–500k; institutional infrastructure $500k–2m; competitive direct-access HFT may require several million or much more including capital. All are illustrative planning ranges, not vendor quotes or funding commitments. Example annual operating cost: one $120k employee + 20% payroll burden + $500/month data + $300/month cloud + $10k other = $163,600, excluding founder pay, contingency, trading capital and exchange fees. Obtain written data quotes and counsel estimates before committing funds.

# 22. Company structure, compliance and scientific research agenda
ResearchOS Technologies may be a Delaware C-corporation if venture funding is pursued, subject to attorney and tax advice. ResearchOS Labs can initially be an internal R&D program, not a separate legal entity. ResearchOS Capital is a potential separately capitalized own-account business only after authorization, controls, demonstrable net edge and conflict policy. Outside capital management is another legal boundary.

| Activity | Review required before commercial launch |
|---|---|
| Research software / APIs | Data licenses, IP ownership, privacy, cybersecurity, marketing claims |
| Personalized investment advice | Investment adviser status, exclusions/exemptions, state/federal rules |
| Customer order routing | Broker-dealer status, contracts, supervision, best execution as applicable |
| Direct/sponsored securities access | Broker-dealer risk controls under SEC Rule 15c3-5 [S8] |
| Own-account trading | Trader vs dealer analysis, securities/futures rules, surveillance and tax |
| Matching third-party orders | Exchange/ATS and broker-dealer implications [S9] |
| Managing external capital | Adviser/fund rules, possible CFTC/NFA obligations and conflicts |

US immigration and employer policies are a separate gate: ownership does not by itself authorize work for a startup. USCIS describes beneficiary-owner H-1B pathways subject to requirements [S10]. Obtain individualized immigration and employment/IP advice before active founder work, customer contracts or compensation. Do not treat unpaid work as automatically permitted. Keep personal immigration details out of public versions of the strategy. This document is not legal, tax or investment advice.

**ResearchOS Labs academic tracks:** applied mathematics (linear algebra, calculus, numerical methods); probability/statistics (stochastic processes, inference); financial economics (asset pricing, econometrics, market microstructure); financial engineering (derivatives, credit, risk); computer science (data structures, concurrency, distributed systems, automata); high-performance computing (C++, SIMD, CUDA, FPGA); operations research (convex optimization, control, scheduling, game theory); AI (ML, reinforcement learning, agents and validation).

**Reading sequence:** Larry Harris, Trading and Exchanges; Maureen O'Hara, Market Microstructure Theory; Cartea/Jaimungal/Penalva, Algorithmic and High-Frequency Trading; John Hull, Options, Futures, and Other Derivatives; Steven Shreve, Stochastic Calculus for Finance; Glasserman, Monte Carlo Methods in Financial Engineering; Ernest Chan, Quantitative Trading; López de Prado, Advances in Financial Machine Learning; Williams, C++ Concurrency in Action; Kleppmann, Designing Data-Intensive Applications; Boyd/Vandenberghe, Convex Optimization. Translate chapters into reproducible experiments, benchmarks and internal research notes rather than reading alone.

**Final decision:** continue TradeScope, stabilize main and extract MarketCore alongside existing QuantCore. The first commercial bet is evidence-backed order-level research and simulation; HFT is a future business, not the initial product. Validate this direction with customers and technical evidence before expanding across every research domain.

# Appendix. Source register and limitations
Repository evidence (accessed 6 December 2026; links require repository access where applicable):

- [S1] ResearchOS root README: https://github.com/sid-cha/ResearchOS/blob/main/README.md
- [S2] PR #21, merged 2 December 2026, and changed-file inventory: https://github.com/sid-cha/ResearchOS/pull/21
- [S3] PR #21 feature inventory and acceptance plan: https://github.com/sid-cha/ResearchOS/blob/main/apps/tradescope/docs/PR21_FEATURES_AND_TEST_PLAN.md
- [S4] Integration strategy, prepared 12 November 2026: https://github.com/sid-cha/ResearchOS/blob/main/docs/RESEARCHOS_INTEGRATION_STRATEGY.md
- [S6] TradeScope finance PRD: https://github.com/sid-cha/ResearchOS/blob/main/docs/TRADESCOPE_QUANT_FINANCE_PRD.md
- Earlier feature inventory: https://github.com/sid-cha/ResearchOS/blob/main/apps/tradescope/docs/FEATURE_STATUS.md
- Existing QuantCore: https://github.com/sid-cha/ResearchOS/tree/main/engines/quant-core
- Native benchmark: https://github.com/sid-cha/ResearchOS/blob/main/benchmarks/quant-core-v0.1.md

External references (verified selected public pages 6 December 2026; links also useful for future due diligence):

- [S5] Cboe, 2025 US equities year in review: https://www.cboe.com/insights/posts/2025-u-s-equities-year-in-review
- [S7] Nasdaq US equity data products and TotalView: https://www.nasdaq.com/products/data/equities/nasdaq
- [S8] SEC, market access risk controls FAQ: https://www.sec.gov/rules-regulations/staff-guidance/trading-markets-frequently-asked-questions/divisionsmarketregfaq-0
- [S9] SEC, broker-dealer registration guide: https://www.sec.gov/about/divisions-offices/division-trading-markets/division-trading-markets-compliance-guides/guide-broker-dealer-registration
- [S10] USCIS, H-1B FAQs and beneficiary owners: https://www.uscis.gov/working-in-the-united-states/temporary-workers/h-1b-specialty-occupations-and-fashion-models/uscis-actions-to-support-adjustment-of-status-applicants-who-are-in-h-1b-status-in-the-united-states
- Market data candidates: https://databento.com/ ; https://alpaca.markets/data ; https://www.nyse.com/market-data/historical ; https://datamine.new.cmegroup.com/
- Official public sources: https://data.sec.gov/ ; https://fred.stlouisfed.org/ ; https://alfred.stlouisfed.org/
- Competitive study candidates: https://www.bmlltech.com/ ; https://www.quantconnect.com/ ; https://flextrade.com/ ; https://bookmap.com/

**Limitations and assumptions:** Selected current repository files and PR metadata/changed paths were inspected; the complete main branch, subsequent commits, actual deployed environment, live credentials and test execution were not independently audited. Existing feature status is documentation-based and may differ from runtime. Earlier roadmap features are treated as proposed unless documented. No code, issues or repository files were modified. Architecture names, first venue/universe, technology choices, dates, budgets, prices and customer targets are proposed defaults. Actual costs, data permissions, customer demand, legal status and strategy profitability remain unverified. Review and revise the document after Sprint 9; use the Markdown edition as the version-controlled source of truth.
