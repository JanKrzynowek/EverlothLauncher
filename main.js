const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const { autoUpdater } = require("electron-updater");

// Tłumienie ostrzeżenia o przestarzałym module punycode (DEP0040)
const originalEmitWarning = process.emitWarning;
process.emitWarning = (warning, ...args) => {
  if (typeof warning === "string" && warning.includes("punycode")) return;
  if (warning && warning.code === "DEP0040") return;
  return originalEmitWarning.call(process, warning, ...args);
};

const { Auth } = require("msmc");

ipcMain.handle("login", async (event) => {
  const authManager = new Auth("select_account");
  // "electron" działa poprawnie tylko w procesie głównym (Main Process)
  const xboxManager = await authManager.launch("electron");
  const token = await xboxManager.getMinecraft();

  // Zwracamy token dla gry ORAZ token odświeżania, aby pamiętać sesję
  return {
    mclc: token.mclc(),
    refresh: xboxManager.msToken.refresh_token,
  };
});

ipcMain.handle("refresh", async (event, refreshToken) => {
  const authManager = new Auth("select_account");
  const xboxManager = await authManager.refresh(refreshToken);
  const token = await xboxManager.getMinecraft();

  return {
    mclc: token.mclc(),
    refresh: xboxManager.msToken.refresh_token,
  };
});

ipcMain.handle("select-directory", async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    properties: ["openDirectory"],
    title: "Wybierz folder instalacyjny",
  });
  if (canceled || filePaths.length === 0) {
    return null;
  } else {
    return filePaths[0];
  }
});

function createWindow() {
  const win = new BrowserWindow({
    width: 900,
    height: 600,
    frame: false, // Usuwamy standardową ramkę Windowsa dla lepszego wyglądu
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  win.loadFile("index.html");

  // --- LOGIKA AUTO-AKTUALIZACJI ---
  autoUpdater.autoDownload = false; // Chcemy dać użytkownikowi wybór

  autoUpdater.on("update-available", (info) => {
    win.webContents.send("update-available", info.version);
  });

  autoUpdater.on("download-progress", (progressObj) => {
    win.webContents.send("download-progress", progressObj.percent);
  });

  autoUpdater.on("update-downloaded", () => {
    win.webContents.send("update-downloaded");
  });

  ipcMain.on("start-download", () => {
    autoUpdater.downloadUpdate();
  });

  ipcMain.on("install-update", () => {
    autoUpdater.quitAndInstall();
  });

  // Sprawdź aktualizacje po załadowaniu okna
  win.webContents.on("did-finish-load", () => {
    autoUpdater.checkForUpdatesAndNotify();
  });
}

app.whenReady().then(createWindow);
