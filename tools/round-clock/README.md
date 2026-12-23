# Shop O'Round the Clock: purchase time and website orders (2026-12-23)

Owner rules
- Website orders only. In-person sales never earn this badge.
- The badge goes by when the customer paid, locked once. Shipping or closing an order never changes it.
- Time zone: the customer's browser at checkout first; for older orders, an estimate from the billing ZIP. No usable billing ZIP means no badge.
- Every other badge family is unchanged.

Status: LIVE in Production since 2026-12-23, approved by Pepper.
- Production applied the same SQL as migration 20261223130000 in two parts: round_clock_purchase_time_evidence_records, then round_clock_purchase_time_badge_check (after both importers were deployed as v23).
- Confirmed on real orders: Square Online orders arrive as ECOMMERCE_API with a billing ZIP; in-person sales arrive as SQUARE_POS.
- Customers imported before this date need their evidence added once. New signups and new orders are automatic.

Tests
- scenario_rollback.sql: Testing only, always rolls back. Run before and after; "others_md5" must match.
- importer_compare.ts: runs the old and new importer code against a stand-in Square and compares every write.

Undo: restore pj_round_clock_evaluate_purchase from 20261030223000 and redeploy the previous importers. The new tables can stay unused.
