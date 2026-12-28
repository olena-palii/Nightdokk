# Prototype

The prototype is the planned UI on mock data. Every new feature starts here, and the ones you like move into the product one at a time. The prototype stays after the two have met: it is where the next features are tried, always beside the product.

[`docs/development.md`](../../../docs/development.md#prototype-and-gallery) says how to open it.

## From the prototype to the product

1. **Build it in the prototype.** Its components go in `features/<name>/`, shared pieces in `ui/`, its rules in `domain/`, and its data in `mocks/`. It reads them through a slice of the store: a contract in `store/<slice>.ts` and its mock in `prototype/slices/<slice>.ts`.
2. **Move it in one pull request** when it is right. That pull request adds what the backend needs, implements the feature's part of the store with the API, and shows the feature in the product. The feature's components stay as they are.
3. **Keep it in the prototype.** It still runs there on mock data, so a later change to it is tried in the prototype first.

## Rules

- **One copy of each component.** The product and the prototype render the same code from `features/` and `ui/`. Never copy a component into a product version; the two copies drift within weeks.
- **Features do not know where their data comes from.** They read and change state through one store interface. The interface is `store/`, one file per slice. The prototype implements each slice with mocks in `prototype/slices/`, and `prototype/store.tsx` provides them; the product provides the slices it shows, implemented with the API. Controls that stand in for agents are in the `demo` slice, which only the prototype provides, so a feature hides them without it.
- **The start form of the Orchestrators tab (`features/runs-list/StartRunDialog.tsx`) and the run page (`features/run-details/`) with its issues (`features/run-issue-list/`) are exempt:** the prototype does not show those pages yet, so they are first tried in the product and move to the prototype with the page. The prototype's own `features/run-issues/` still shows the older mock issues and is replaced then.
- **The product shows only the features moved to it, with real data;** the prototype shows them all. A feature that is not moved has no page, button or placeholder in the product. The only ways between the two are **Open prototype** and **Open production** at the bottom of the Map.
- **Mocks never reach the product.** Product code never imports `prototype/` or `mocks/`, and [`docs/architecture/model.c4`](../../../docs/architecture/model.c4) enforces it. The prototype has a page of its own, `prototype.html`, as the gallery has, and `npm run build` fails when the product page loads a module of `prototype/`, `mocks/` or `gallery/`.
- **Mocks use the API's types.** Once the backend serves a feature's data, its mocks are typed with the generated API types ([`api-types`](../../../docs/roadmap.md)), so the prototype cannot show data the product cannot get.

## Where things are

| Folder           | Holds                                                 |
| ---------------- | ----------------------------------------------------- |
| `prototype/`     | The pages, the routes, and the mock store             |
| `store/`         | What features read and change, one contract per slice |
| `features/`      | One folder per feature, shared with the product       |
| `ui/`, `styles/` | Shared components and themes                          |
| `domain/`        | Types and rules, with no imports from outside it      |
| `mocks/`         | The prototype's data                                  |
| `gallery/`       | Every shared component in each of its states          |
