# Local SQL editor

Use Node.js 22.13 or newer on the Node 22 line. Run these commands from the repository root in separate PowerShell windows.

Start the API with the compiled engine at `SQL/SQL/bin/dbms.exe`. Its data directory is relative to the API working directory.

```powershell
Set-Location SQL/dbms-api
npm ci
node index.js
```

Start the Vite editor and open http://127.0.0.1:3000.

```powershell
Set-Location SQL/dbms-ui
npm ci
npm start
```

The API listens on 127.0.0.1 port 3001. It shares a single database process across clients and has no user authentication. Use it only on a trusted single-user machine. Do not expose it through a tunnel or proxy. A timeout or oversized response restarts the engine and resets session state.

Run `npm test` and `npm audit` in each package directory. In the UI directory, `npm run build` writes static files to `dist`.
