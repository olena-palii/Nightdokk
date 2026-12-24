export const SAMPLE_DIFF = `@@ -81,9 +81,12 @@ export function reconcile(rows: StatementRow[]) {
   const totals = new Map<string, number>();
   for (const row of rows) {
-    const amount = round(row.amount * row.rate);
-    totals.set(row.account, (totals.get(row.account) ?? 0) + amount);
+    if (row.currency !== rows[0]?.currency) {
+      throw new MixedCurrencyError(row.index);
+    }
+    const amount = row.amount * row.rate;
+    totals.set(row.account, (totals.get(row.account) ?? 0) + amount);
   }
   return totals;
 }`;
