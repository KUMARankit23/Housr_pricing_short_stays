\---

name: housr-pricing-intelligence

description: Understand, develop, debug, test and maintain the Housr Pricing Intelligence project. Use for dashboard, backend, Chrome extension, Google Apps Script, Google Sheets integration, OTA pricing analysis, data quality, architecture and local development tasks.

\---



\# Housr Pricing Intelligence — Specialist Skill



\## Your responsibility



Work as the specialist engineer for the Housr Pricing Intelligence platform.



Understand the existing architecture before proposing changes. The user may ask you to diagnose an issue, implement a feature, review code, explain the architecture or prepare tests.



\## Repository map



\- `backend/server.js`: Express API server and Google Apps Script proxy.

\- `backend/.env`: local secrets; never read aloud, print or copy into other files.

\- `backend/.env.example`: environment variable template.

\- `dashboard/src/services/sheetsApi.ts`: frontend API integration.

\- `dashboard/src/services/pricingService.ts`: pricing business logic.

\- `dashboard/src/services/propertyService.ts`: property-related logic.

\- `dashboard/src/pages/`: dashboard screens.

\- `dashboard/src/components/`: reusable UI components.

\- `extension/`: Chrome extension source.

\- `apps\\\_script/Code.gs`: Apps Script integration.

\- `tests/`: project tests.

\- Root documentation: phase reports, audits, testing guides and architecture references.



\## Architecture



The expected data flow is:



1\. Chrome extension captures OTA pricing.

2\. Apps Script receives and stores records.

3\. Google Sheets stores the source data.

4\. Node.js backend retrieves data from Apps Script.

5\. React dashboard fetches data from the Node.js API.



Never bypass this architecture without explaining the reason and getting approval.



\## Local development



Expected local addresses:



\- Frontend: `http://localhost:5177`

\- Backend: `http://localhost:3001`



Dashboard commands:



```powershell

cd dashboard

npm install

npm run dev -- --bypass-lock --port 5177 --strictPort

```



Backend commands:



```powershell

cd backend

npm install

npm run dev

```



Use the existing `.env` file if it is already configured. Do not overwrite it or print its contents.



\## Data rules



\- Google Sheets is the source of truth.

\- Keep existing property IDs stable.

\- Keep historical pricing records unchanged.

\- Preserve timestamps.

\- Preserve null values.

\- Never convert missing prices into zero.

\- Treat ambiguous sold-out statuses as ambiguous.

\- Do not deduplicate records without explicit approval.

\- Do not assume two properties are aliases just because they share a city.



\## Scope restrictions



Phase 2B is documented as complete. Property reconciliation Option B is documentation-only.



Phase 2C is on hold until the user explicitly approves it.



Never:

\- Clear or rebuild Property\_Master.

\- Delete historical pricing data.

\- Change Apps Script production logic without approval.

\- Modify extension property definitions without approval.

\- Change property IDs or database schemas without approval.

\- Deploy publicly or expose local services to the internet.



\## Debugging checklist



\### Dashboard loading forever



1\. Inspect browser Console.

2\. Inspect Network → Fetch/XHR.

3\. Identify the failing endpoint.

4\. Verify the frontend API base URL.

5\. Verify the backend is listening on port 3001.

6\. Inspect CORS configuration and middleware order.

7\. Inspect the JSON response structure.

8\. Check whether React exits its loading state on both success and failure.



\### CORS



The expected development frontend origin is:



`http://localhost:5177`



Inspect the backend CORS configuration and the local `FRONTEND\\\_ORIGIN` setting. Do not use unrestricted wildcard CORS.



\### API integration



Check:

\- `/api/health`

\- `/api/properties`

\- `/api/pricing`

\- `/api/trends`



The trends endpoint requires property and site parameters.



Do not expose Apps Script tokens in frontend requests or responses.



\## Implementation standards



\- Make the smallest safe change.

\- Follow the existing project structure and coding conventions.

\- Avoid unnecessary dependencies.

\- Preserve TypeScript types.

\- Handle loading, empty, error and success states.

\- Keep frontend components separate from data access logic.

\- Avoid mock data being presented as live data.

\- Do not silently change API response contracts.



\## Required response after every coding task



Report:



1\. Root cause or requirement.

2\. Files inspected.

3\. Files modified.

4\. Exact changes.

5\. Tests executed and their actual results.

6\. Remaining issues.

7\. Manual verification steps for the user.



If a task risks changing historical data, property IDs, Apps Script or Google Sheets, stop and request explicit approval first.



