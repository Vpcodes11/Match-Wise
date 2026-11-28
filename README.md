# MatchWise

Three-way invoice matching in the browser: load purchase orders, goods receipts and supplier invoices
(CSV or Excel) and get every over-billed quantity, price increase, missing receipt, duplicate line,
tax difference and unknown item, with the amount at risk (invoiced − payable at PO price for what
was received). Files are parsed and matched locally and are never uploaded.

## How matching works

- Lines are keyed by **PO number + item code** (codes normalised: case and punctuation ignored). A
  receipt or invoice line without a PO number matches by item code only if exactly one PO line has it.
- Payable = min(ordered, received) × PO unit price. At-risk adds up the exceptions so that it equals
  invoiced − payable (no double counting; short deliveries are informational).
- Tolerances: quantity (units), unit price (amount) and a rounding threshold.
- Header names are flexible (e.g. `SKU`/`Item Code`/`Part Number`, `Qty`/`Quantity`, `Total`/`Amount`);
  each upload card has a CSV template. Numbers like `1,234.50`, `1.234,50` and `(12.00)` are understood.
- Exports escape spreadsheet formulas.

## Plans

Free: up to 25 invoice lines per run and the exceptions CSV. Pro (monthly or yearly through Dodo
Payments): unlimited lines, Excel workbook and line-by-line CSV. Pro is a signed token in the browser
(`src/lib/entitlement.ts`), re-checked with Dodo on load; there are no accounts.

## Deploy (Vercel)

1. Import the repo (framework: Vite). `api/*.ts` become serverless functions.
2. In Dodo Payments create "MatchWise Pro" monthly and yearly subscription products.
3. Set the variables in `.env.example` (`ENTITLEMENT_SECRET`: `openssl rand -hex 32`).
4. Fill in the `[ADD: …]` placeholders on `/terms`, `/privacy`, `/refunds` (or the `VITE_LEGAL_*` vars).
5. Check `/api/health`, then subscribe with a Dodo test card in `test_mode`.

## Develop

```bash
npm install
npm run dev        # UI; `npx vercel dev` to run api/ too
npm test           # engine, parser, export and API tests
npm run build
```
