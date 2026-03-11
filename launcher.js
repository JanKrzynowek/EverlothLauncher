// Tłumienie ostrzeżenia o przestarzałym module punycode (DEP0040)
const originalEmitWarning = process.emitWarning;
process.emitWarning = (warning, ...args) => {
  if (typeof warning === "string" && warning.includes("punycode")) return;
  if (warning && warning.code === "DEP0040") return;
  return originalEmitWarning.call(process, warning, ...args);
};

const { Client } = require("minecraft-launcher-core");
const { ipcRenderer, shell } = require("electron");
const axios = require("axios");
const AdmZip = require("adm-zip");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawnSync } = require("child_process");

// Elementy UI
const playBtn = document.getElementById("play-btn");
const closeBtn = document.getElementById("close-btn");
// Element statusu - jeśli nie istnieje w HTML, tworzymy go dynamicznie
const status = document.getElementById("status");
const loginBtn = document.getElementById("login-btn");
const logoutBtn = document.getElementById("logout-btn");
const loggedInView = document.getElementById("logged-in-view");
const userNameSpan = document.getElementById("user-name");
const userSkinImg = document.getElementById("user-skin");
const settingsBtn = document.getElementById("settings-btn");
const settingsModal = document.getElementById("settings-modal");
const saveSettingsBtn = document.getElementById("save-settings-btn");
const repairBtn = document.getElementById("repair-btn");
const installPathInput = document.getElementById("install-path-input");
const browsePathBtn = document.getElementById("browse-path-btn");
const openFolderBtn = document.getElementById("open-folder-btn");
const closeLauncherCheckbox = document.getElementById(
  "close-launcher-checkbox",
);
const ramSlider = document.getElementById("ram-slider");
const ramValue = document.getElementById("ram-value");
const progressBar = document.getElementById("progress-bar");
const progressContainer = document.getElementById("progress-container");
const serverStatusText = document.getElementById("server-status-text");
const runesContainer = document.getElementById("runes-container");
const clickSound = document.getElementById("click-sound");
const updateNotification = document.getElementById("update-notification");
const updateText = document.getElementById("update-text");
const updateBtn = document.getElementById("update-btn");

// Obsługa dźwięku kliknięcia
function playClickSound() {
  if (clickSound) {
    clickSound.currentTime = 0;
    clickSound.play().catch(() => {}); // Ignoruj błędy (np. brak pliku)
  }
}

[
  closeBtn,
  settingsBtn,
  loginBtn,
  logoutBtn,
  playBtn,
  saveSettingsBtn,
  repairBtn,
  browsePathBtn,
  openFolderBtn,
  updateBtn,
].forEach((el) => {
  if (el) {
    el.addEventListener("click", () => {
      if (!el.disabled) playClickSound();
    });
  }
});

// Obsługa zamknięcia okna
closeBtn.addEventListener("click", () => {
  window.close();
});

// Ścieżka do plików gry: C:\Users\TwójUser\AppData\Roaming\Everloth
const defaultRootPath = path.join(process.env.APPDATA, "Everloth");
let rootPath, authFilePath, localVersionPath;

function getRootPath() {
  return localStorage.getItem("installPath") || defaultRootPath;
}

function updatePaths() {
  rootPath = getRootPath();
  authFilePath = path.join(rootPath, "auth.json");
  localVersionPath = path.join(rootPath, "everloth-version.json");
}

updatePaths(); // Ustaw ścieżki przy starcie

const versionUrl =
  "https://raw.githubusercontent.com/JanKrzynowek/EverlothLauncher/main/version.json";
const serverIp = "everloth.com";

let userAuth = null;
let remotePackInfo = null; // Przechowa informacje o paczce z serwera

// --- OBSŁUGA USTAWIEŃ (RAM) ---

// Ustaw maksymalną wartość suwaka na podstawie RAMu komputera
const totalMem = Math.round(os.totalmem() / 1024 / 1024 / 1024);
ramSlider.max = totalMem;

// Wczytaj zapisany RAM przy starcie (domyślnie 6GB)
const savedRam = localStorage.getItem("ramAmount");
if (savedRam) {
  let validRam = Math.max(parseInt(savedRam), 6);
  if (validRam > totalMem) validRam = totalMem;
  ramSlider.value = validRam;
  ramValue.innerText = validRam;
}

// Otwieranie modala
settingsBtn.addEventListener("click", () => {
  installPathInput.value = getRootPath();
  closeLauncherCheckbox.checked =
    localStorage.getItem("closeLauncher") === "true";
  settingsModal.style.display = "flex";
});

// Aktualizacja tekstu przy przesuwaniu suwaka
ramSlider.addEventListener("input", (e) => {
  ramValue.innerText = e.target.value;
});

// Zapisywanie i zamykanie
saveSettingsBtn.addEventListener("click", () => {
  const oldPath = getRootPath();
  const newPath = installPathInput.value;

  localStorage.setItem("ramAmount", ramSlider.value);
  localStorage.setItem("closeLauncher", closeLauncherCheckbox.checked);
  if (newPath && newPath.trim() !== "") {
    localStorage.setItem("installPath", newPath);
  }

  settingsModal.style.display = "none";

  if (oldPath !== newPath && newPath && newPath.trim() !== "") {
    alert(
      "Ścieżka instalacji została zmieniona. Aplikacja zostanie ponownie uruchomiona, aby zastosować zmiany.",
    );
    window.location.reload();
  }
});

browsePathBtn.addEventListener("click", async () => {
  browsePathBtn.disabled = true;
  const selectedPath = await ipcRenderer.invoke("select-directory");
  if (selectedPath) {
    installPathInput.value = selectedPath;
  }
  browsePathBtn.disabled = false;
});

// Obsługa przycisku "Otwórz folder gry"
openFolderBtn.addEventListener("click", () => {
  shell.openPath(rootPath);
});

// Obsługa przycisku "Napraw pliki"
repairBtn.addEventListener("click", () => {
  const versionsPath = path.join(rootPath, "versions");
  const isInstalled = fs.existsSync(localVersionPath);

  // Sprawdź integralność: czy folder versions istnieje, jeśli gra jest zainstalowana?
  const integrityOk = !isInstalled || fs.existsSync(versionsPath);

  if (
    !integrityOk ||
    confirm(
      "Czy chcesz wymusić naprawę plików? Spowoduje to konieczność ponownej instalacji.",
    )
  ) {
    if (fs.existsSync(localVersionPath)) {
      fs.unlinkSync(localVersionPath);
    }
    // Usuwamy folder versions, aby wyczyścić potencjalnie uszkodzone pliki
    if (fs.existsSync(versionsPath)) {
      fs.rmSync(versionsPath, { recursive: true, force: true });
    }
    status.innerText = "Tryb naprawy: Kliknij ZAINSTALUJ, aby pobrać pliki.";
    checkInstallationAndUpdates(); // Odśwież przycisk (zmieni się na ZAINSTALUJ)
    settingsModal.style.display = "none";
  }
});

// --- KONIEC OBSŁUGI USTAWIEŃ ---

// --- EFEKT RUN ---
const runeChars = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛈᛇᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";

function createRune() {
  if (!runesContainer) return;
  const rune = document.createElement("div");
  rune.innerText = runeChars[Math.floor(Math.random() * runeChars.length)];
  rune.classList.add("rune");
  rune.style.left = Math.random() * 100 + "vw";
  const duration = Math.random() * 5 + 5; // 5-10s
  rune.style.animationDuration = duration + "s";
  rune.style.fontSize = Math.random() * 20 + 14 + "px";

  runesContainer.appendChild(rune);

  setTimeout(() => {
    rune.remove();
  }, duration * 1000);
}

setInterval(createRune, 300);

// Funkcja sprawdzająca status serwera
async function updateServerStatus() {
  try {
    // Używamy publicznego API mcsrvstat.us do sprawdzenia statusu
    const response = await axios.get(`https://api.mcsrvstat.us/2/${serverIp}`);
    if (response.data.online) {
      serverStatusText.innerText = `ONLINE (${response.data.players.online}/${response.data.players.max})`;
      serverStatusText.className = "status-online";
      if (runesContainer) {
        runesContainer.classList.remove("offline");
        runesContainer.classList.add("online");
      }
    } else {
      serverStatusText.innerText = "OFFLINE";
      serverStatusText.className = "status-offline";
      if (runesContainer) {
        runesContainer.classList.add("offline");
        runesContainer.classList.remove("online");
      }
    }
  } catch (e) {
    serverStatusText.innerText = "Nieznany";
    serverStatusText.className = "status-offline";
    if (runesContainer) {
      runesContainer.classList.add("offline");
      runesContainer.classList.remove("online");
    }
  }
}

function setProgress(percent) {
  progressBar.style.width = percent + "%";
}

// Funkcja pomocnicza do instalacji loadera (Fabric)
async function ensureLoaderInstalled(rootPath, deps) {
  if (deps["fabric-loader"]) {
    const mcVersion = deps.minecraft;
    const fabricVersion = deps["fabric-loader"];
    const versionId = `fabric-loader-${fabricVersion}-${mcVersion}`;
    const versionDir = path.join(rootPath, "versions", versionId);
    const versionJsonPath = path.join(versionDir, `${versionId}.json`);

    if (!fs.existsSync(versionJsonPath)) {
      status.innerText = "Pobieranie profilu Fabric...";
      if (!fs.existsSync(versionDir)) {
        fs.mkdirSync(versionDir, { recursive: true });
      }
      const url = `https://meta.fabricmc.net/v2/versions/loader/${mcVersion}/${fabricVersion}/profile/json`;
      try {
        const response = await axios.get(url);
        fs.writeFileSync(
          versionJsonPath,
          JSON.stringify(response.data, null, 2),
        );
      } catch (e) {
        throw new Error(`Nie udało się pobrać profilu Fabric: ${e.message}`);
      }
    }
  }
}

// Funkcja szybkiego sprawdzania i naprawy brakujących plików modów
async function quickModCheck() {
  if (!fs.existsSync(localVersionPath)) return;

  let localInfo;
  try {
    localInfo = JSON.parse(fs.readFileSync(localVersionPath, "utf-8"));
  } catch (e) {
    return;
  }

  // Jeśli w pliku wersji nie ma listy plików, pomijamy sprawdzanie (stara wersja instalacji)
  if (!localInfo.files) return;

  status.innerText = "Weryfikacja plików gry...";

  // Optymalizacja: Asynchroniczne sprawdzanie plików (dużo szybsze niż pętla)
  const checkPromises = localInfo.files.map(async (file) => {
    try {
      await fs.promises.access(path.join(rootPath, file.path));
      return null;
    } catch {
      return file;
    }
  });

  const results = await Promise.all(checkPromises);
  const missingFiles = results.filter((f) => f !== null);

  if (missingFiles.length > 0) {
    status.innerText = `Pobieranie ${missingFiles.length} brakujących plików...`;
    let downloadedCount = 0;

    // Równoległe pobieranie brakujących plików
    const downloadPromises = missingFiles.map(async (file) => {
      if (file.downloads && file.downloads[0]) {
        const filePath = path.join(rootPath, file.path);
        const fileDir = path.dirname(filePath);
        if (!fs.existsSync(fileDir)) fs.mkdirSync(fileDir, { recursive: true });

        try {
          const res = await axios.get(file.downloads[0], {
            responseType: "arraybuffer",
          });
          fs.writeFileSync(filePath, Buffer.from(res.data));
          downloadedCount++;
          status.innerText = `Naprawianie: ${downloadedCount}/${missingFiles.length}`;
        } catch (e) {
          console.error(`Nie udało się pobrać ${file.path}`, e);
        }
      }
    });

    await Promise.all(downloadPromises);
    status.innerText = "Weryfikacja zakończona.";
  }
}

// Funkcja blokująca/odblokowująca interfejs
function toggleInputs(isDisabled) {
  ramSlider.disabled = isDisabled;
  settingsBtn.style.pointerEvents = isDisabled ? "none" : "auto";
  settingsBtn.style.opacity = isDisabled ? "0.5" : "1";
  loginBtn.disabled = isDisabled;
  logoutBtn.disabled = isDisabled;
  if (isDisabled) {
    settingsModal.style.display = "none"; // Wymuś zamknięcie ustawień
  }
}

// Nowa funkcja do uruchamiania gry
async function launchGame() {
  const launcher = new Client();
  status.innerText = "Uruchamianie gry...";
  try {
    // Szybkie sprawdzenie czy nie brakuje modów
    await quickModCheck();

    // Odczytaj informacje o wersji gry z pliku lokalnego
    if (!fs.existsSync(localVersionPath)) {
      throw new Error("Brak pliku wersji. Uruchom instalację/aktualizację.");
    }
    const localInfo = JSON.parse(fs.readFileSync(localVersionPath, "utf-8"));
    const deps = localInfo.dependencies;
    if (!deps || !deps.minecraft) {
      throw new Error(
        "Nieprawidłowy plik wersji. Brak zdefiniowanej wersji Minecrafta.",
      );
    }

    await ensureLoaderInstalled(rootPath, deps);

    // Przygotuj opcje wersji dla launchera
    const versionInfo = {
      number: deps.minecraft,
      type: "release",
    };

    // Sprawdź, czy jest modloader (Forge/Fabric) i ustaw odpowiednią wersję custom
    if (deps["fabric-loader"]) {
      // Dla Fabric, format to: fabric-loader-<loader_version>-<mc_version>
      versionInfo.custom = `fabric-loader-${deps["fabric-loader"]}-${deps.minecraft}`;
    } else if (deps.forge) {
      // Dla Forge, format to: <mc_version>-forge-<forge_version>
      versionInfo.custom = `${deps.minecraft}-forge-${deps.forge}`;
    }

    // Sprawdź czy Java jest dostępna w systemie
    try {
      const javaCheck = spawnSync("java", ["-version"]);
      if (javaCheck.error) {
        throw new Error(
          "Nie wykryto instalacji Java. Upewnij się, że Java jest zainstalowana i dodana do zmiennej PATH.",
        );
      }
    } catch (e) {
      throw new Error("Błąd weryfikacji Java: " + e.message);
    }

    let opts = {
      clientPackage: null,
      authorization: userAuth,
      root: rootPath,
      version: versionInfo, // Używamy dynamicznie zbudowanych informacji o wersji
      memory: {
        max: ramSlider.value + "G",
        min: "6G",
      },
      customArgs: [
        "-XX:+UnlockExperimentalVMOptions",
        "-XX:+UseG1GC",
        "-XX:G1NewSizePercent=20",
        "-XX:G1ReservePercent=20",
        "-XX:MaxGCPauseMillis=50",
        "-XX:G1HeapRegionSize=32M",
        "-XX:+ParallelRefProcEnabled", // Przyspiesza procesy GC
        "-XX:+PerfDisableSharedMem", // Eliminuje przycięcia przy wysokim użyciu dysku
      ],
      detached: true,
      overrides: {
        maxSockets: 64, // Znacznie przyspiesza sprawdzanie/pobieranie assetów Minecrafta
      },
    };

    // Na Windowsie używamy javaw zamiast java, aby ukryć dodatkowe okno konsoli
    if (os.platform() === "win32") {
      opts.javaPath = "javaw";
    }

    let lastLog = "";

    launcher.on("progress", (e) => {
      const percent = Math.round((e.task / e.total) * 100);
      status.innerText = `Pobieranie zasobów: ${e.type} ${percent}%`;
      setProgress(percent);
    });
    launcher.on("debug", (e) => console.log("[Launcher]", e));
    launcher.on("data", (e) => {
      const line = e.toString();
      console.log("[Game]", line);
      lastLog = line;
    });
    launcher.on("close", (code) => {
      setProgress(0);
      if (code !== 0) {
        status.innerText = `Błąd gry (Kod: ${code})! Sprawdź konsolę (Ctrl+Shift+I).`;
        playBtn.disabled = false;
        toggleInputs(false);
      } else {
        status.innerText = "Gra zamknięta";
        checkInstallationAndUpdates(); // Sprawdź ponownie stan gry po jej zamknięciu
      }
    });

    await launcher.launch(opts);
    toggleInputs(true); // Zablokuj UI po udanym uruchomieniu
    status.innerText = "Gra uruchomiona!";

    if (localStorage.getItem("closeLauncher") === "true") {
      setTimeout(() => window.close(), 2000);
    }
  } catch (err) {
    console.error("Błąd uruchamiania:", err);
    status.innerText = "Błąd uruchamiania: " + err.message;
    playBtn.disabled = false;
    toggleInputs(false);
  }
}

// Nowa funkcja do pobierania i instalacji paczki
async function downloadAndInstallPack(packUrl, isUpdate = false) {
  status.innerText = isUpdate
    ? "Pobieranie aktualizacji..."
    : "Pobieranie paczki .mrpack...";
  setProgress(0);
  try {
    if (!fs.existsSync(rootPath)) {
      fs.mkdirSync(rootPath, { recursive: true });
    }

    // 1. Pobierz plik .mrpack
    const response = await axios.get(packUrl, {
      responseType: "arraybuffer",
      onDownloadProgress: (progressEvent) => {
        if (progressEvent.total) {
          const percentCompleted = Math.round(
            (progressEvent.loaded * 100) / progressEvent.total,
          );
          status.innerText = `Pobieranie pliku mrpack: ${percentCompleted}%`;
          setProgress(percentCompleted);
        }
      },
    });

    const zip = new AdmZip(Buffer.from(response.data));
    const zipEntries = zip.getEntries();

    // 2. Znajdź i odczytaj modrinth.index.json
    const indexEntry = zipEntries.find(
      (entry) => entry.entryName === "modrinth.index.json",
    );
    if (!indexEntry) {
      throw new Error("Nieprawidłowy plik .mrpack: brak modrinth.index.json");
    }
    const indexData = JSON.parse(indexEntry.getData().toString("utf8"));

    // --- LOGIKA PORÓWNYWANIA PLIKÓW ---
    let oldFilePaths = new Set();
    if (isUpdate && fs.existsSync(localVersionPath)) {
      try {
        const oldVersionInfo = JSON.parse(
          fs.readFileSync(localVersionPath, "utf-8"),
        );
        if (oldVersionInfo.files) {
          oldVersionInfo.files.forEach((file) => oldFilePaths.add(file.path));
        }
      } catch (e) {
        console.warn(
          "Nie można odczytać starej listy plików do porównania:",
          e,
        );
      }
    }

    const newFiles = indexData.files;
    const newFilePaths = new Set(newFiles.map((f) => f.path));

    const filesToRemove = isUpdate
      ? [...oldFilePaths].filter((p) => !newFilePaths.has(p))
      : [];
    const filesToDownload = isUpdate
      ? newFiles.filter((f) => !oldFilePaths.has(f.path))
      : newFiles;

    // 3. Usuń niepotrzebne pliki
    if (filesToRemove.length > 0) {
      status.innerText = `Usuwanie ${filesToRemove.length} starych plików...`;
      for (const filePath of filesToRemove) {
        const fullPath = path.join(rootPath, filePath);
        if (fs.existsSync(fullPath)) {
          try {
            fs.unlinkSync(fullPath);
          } catch (e) {
            console.error(`Nie udało się usunąć pliku: ${fullPath}`, e);
          }
        }
      }
    }
    // --- KONIEC LOGIKI PORÓWNYWANIA ---

    // 4. Pobierz pliki z listy (mody, zasoby)
    const totalFiles = filesToDownload.length;
    let downloadedFiles = 0;

    if (totalFiles > 0) {
      status.innerText = `Przygotowywanie do pobrania ${totalFiles} plików...`;

      // Funkcja pomocnicza do pobierania pojedynczego pliku
      const downloadFile = async (fileInfo) => {
        const filePath = path.join(rootPath, fileInfo.path);
        const fileDir = path.dirname(filePath);

        if (!fs.existsSync(fileDir)) {
          fs.mkdirSync(fileDir, { recursive: true });
        }

        // Pobieramy z pierwszego dostępnego linku
        const downloadUrl = fileInfo.downloads[0];
        if (!downloadUrl) return;

        const fileRes = await axios.get(downloadUrl, {
          responseType: "arraybuffer",
        });
        fs.writeFileSync(filePath, Buffer.from(fileRes.data));

        downloadedFiles++;
        const percent = Math.round((downloadedFiles / totalFiles) * 100);
        status.innerText = `Pobieranie plików: ${downloadedFiles}/${totalFiles} (${percent}%)`;
        setProgress(percent);
      };

      // Pobieranie w paczkach (równolegle) po 10 plików naraz
      const batchSize = 10;
      for (let i = 0; i < filesToDownload.length; i += batchSize) {
        const batch = filesToDownload.slice(i, i + batchSize);
        await Promise.all(batch.map(downloadFile));
      }
    }

    // 5. Wypakuj folder 'overrides' (konfiguracja, skrypty itp.)
    status.innerText = "Instalowanie plików konfiguracyjnych...";

    zipEntries.forEach((entry) => {
      if (entry.entryName.startsWith("overrides/")) {
        // Usuwamy "overrides/" z początku ścieżki
        const targetPath = path.join(
          rootPath,
          entry.entryName.replace(/^overrides\//, ""),
        );

        if (entry.isDirectory) {
          if (!fs.existsSync(targetPath))
            fs.mkdirSync(targetPath, { recursive: true });
        } else {
          const targetDir = path.dirname(targetPath);
          if (!fs.existsSync(targetDir))
            fs.mkdirSync(targetDir, { recursive: true });
          fs.writeFileSync(targetPath, entry.getData());
        }
      }
    });

    // Zapisz nową wersję lokalnie
    const newVersionInfo = {
      version: remotePackInfo.version,
      dependencies: indexData.dependencies, // np. { minecraft: '1.20.1', 'fabric-loader': '0.14.21' }
      files: indexData.files, // Zapisujemy listę plików do późniejszej weryfikacji
    };
    fs.writeFileSync(localVersionPath, JSON.stringify(newVersionInfo));

    status.innerText = "Paczka zainstalowana pomyślnie!";
    setProgress(0);
  } catch (e) {
    console.error(e);
    status.innerText = `Błąd instalacji paczki: ${e.message}`;
    setProgress(0);
    throw e; // Rzuć błąd dalej, żeby zatrzymać proces
  }
}

// Nowa funkcja do sprawdzania stanu gry i aktualizacji
async function checkInstallationAndUpdates() {
  if (!userAuth) return; // Nie sprawdzaj, jeśli użytkownik nie jest zalogowany

  setProgress(0);

  let localVersion = null;
  if (fs.existsSync(localVersionPath)) {
    try {
      localVersion = JSON.parse(
        fs.readFileSync(localVersionPath, "utf-8"),
      ).version;
    } catch (e) {
      console.error("Błąd odczytu lokalnej wersji:", e);
    }
  }

  // Wstępne ustawienie przycisku na podstawie lokalnej instalacji
  if (localVersion) {
    playBtn.innerText = "GRAJ";
    playBtn.dataset.action = "play";
    // Jeśli gra jest zainstalowana, odblokuj przycisk natychmiast (nie czekaj na sieć)
    if (
      !playBtn.innerHTML.includes("spinner") &&
      playBtn.innerText !== "W GRZE"
    ) {
      playBtn.disabled = false;
    }
    status.innerText = "Sprawdzanie aktualizacji...";
  } else {
    playBtn.innerText = "ZAINSTALUJ";
    playBtn.dataset.action = "install";
    playBtn.disabled = true; // Zablokuj, dopóki nie pobierzemy info o wersji
    status.innerText = "Pobieranie informacji o wersji...";
  }

  try {
    const response = await axios.get(versionUrl, { timeout: 5000 });
    remotePackInfo = response.data; // np. { version: '1.1.0', url: '...' }

    // Jeśli użytkownik już uruchomił grę (przycisk zablokowany/zmieniony), nie przeszkadzaj
    if (
      localVersion &&
      (playBtn.disabled ||
        playBtn.innerText === "W GRZE" ||
        playBtn.innerHTML.includes("spinner"))
    ) {
      return;
    }

    if (!localVersion) {
      playBtn.innerText = "ZAINSTALUJ";
      playBtn.dataset.action = "install";
      playBtn.disabled = false;
      status.innerText = "Gotowy do instalacji.";
    } else if (remotePackInfo.version !== localVersion) {
      playBtn.innerText = "AKTUALIZUJ";
      playBtn.dataset.action = "update";
      playBtn.disabled = false;
      status.innerText = "Dostępna aktualizacja!";
    } else {
      // Już ustawione na GRAJ
      status.innerText = "";
    }
  } catch (e) {
    console.warn("Błąd sprawdzania aktualizacji:", e.message);
    status.innerText = "Nie można połączyć się z serwerem aktualizacji.";

    if (
      localVersion &&
      (playBtn.disabled ||
        playBtn.innerText === "W GRZE" ||
        playBtn.innerHTML.includes("spinner"))
    ) {
      return;
    }

    if (localVersion) {
      playBtn.innerText = "GRAJ (Offline)";
      playBtn.dataset.action = "play";
      playBtn.disabled = false;
    } else {
      playBtn.innerText = "PONÓW PRÓBĘ";
      playBtn.dataset.action = "check";
      playBtn.disabled = false;
    }
  }
}

function updateUI(isLoggedIn, name = "", uuid = "") {
  if (isLoggedIn) {
    loginBtn.style.display = "none";
    loggedInView.style.display = "flex";
    userNameSpan.innerText = name;
    userSkinImg.src = `https://minotar.net/helm/${name}/32.png`;
    checkInstallationAndUpdates();
  } else {
    loginBtn.style.display = "block";
    loggedInView.style.display = "none";
    playBtn.disabled = true;
    playBtn.innerText = "ZALOGUJ SIĘ ABY GRAĆ";
    status.innerText = ""; // Czyścimy status po wylogowaniu
  }
}

async function loadSession() {
  if (fs.existsSync(authFilePath)) {
    try {
      const savedAuth = JSON.parse(fs.readFileSync(authFilePath, "utf-8"));

      // Jeśli mamy token odświeżania, próbujemy przywrócić sesję w tle
      if (savedAuth && savedAuth.refresh) {
        status.innerText = "Przywracanie sesji...";
        try {
          const newAuthData = await ipcRenderer.invoke(
            "refresh",
            savedAuth.refresh,
          );

          // Aktualizujemy dane (nowy token dostępu i odświeżania)
          userAuth = newAuthData.mclc;
          const toSave = { ...userAuth, refresh: newAuthData.refresh };
          fs.writeFileSync(authFilePath, JSON.stringify(toSave));

          updateUI(true, userAuth.name, userAuth.uuid);
          status.innerText = "Witaj ponownie, " + userAuth.name + "!";
          return; // Sukces, kończymy funkcję
        } catch (e) {
          console.warn("Sesja wygasła, wymagane ponowne logowanie:", e);
        }
      }
    } catch (e) {
      console.error("Błąd odczytu sesji, plik zostanie usunięty:", e);
    }
    // Jeśli dotarliśmy tutaj, to znaczy, że sesja jest nieważna lub stara
    if (fs.existsSync(authFilePath)) fs.unlinkSync(authFilePath);
  }
  updateUI(false);
}

loginBtn.addEventListener("click", async () => {
  status.innerText = "Logowanie...";
  try {
    const authData = await ipcRenderer.invoke("login");
    userAuth = authData.mclc;

    // Zapisujemy token gry ORAZ refresh token
    const toSave = { ...userAuth, refresh: authData.refresh };

    if (!fs.existsSync(rootPath)) fs.mkdirSync(rootPath, { recursive: true });
    fs.writeFileSync(authFilePath, JSON.stringify(toSave));

    updateUI(true, userAuth.name, userAuth.uuid);
    status.innerText = "Zalogowano pomyślnie!";
  } catch (e) {
    status.innerText = "Błąd logowania: " + e.message;
    userAuth = null;
    updateUI(false);
  }
});

logoutBtn.addEventListener("click", () => {
  if (fs.existsSync(authFilePath)) fs.unlinkSync(authFilePath);
  userAuth = null;
  remotePackInfo = null;
  updateUI(false);
  status.innerText = "Wylogowano pomyślnie.";
});

playBtn.addEventListener("click", async () => {
  if (!userAuth || playBtn.disabled) return;

  playBtn.disabled = true;
  const action = playBtn.dataset.action;

  // Dodaj spinner do przycisku
  playBtn.innerHTML = `${playBtn.innerText} <span class="spinner"></span>`;
  toggleInputs(true); // Zablokuj interfejs na czas akcji

  try {
    if (action === "install" || action === "update") {
      if (remotePackInfo && remotePackInfo.url) {
        await downloadAndInstallPack(remotePackInfo.url, action === "update");
        await checkInstallationAndUpdates();

        // Przygotowanie do uruchomienia po instalacji
        playBtn.disabled = true;
        playBtn.innerHTML = "URUCHAMIANIE <span class='spinner'></span>";
        await launchGame();
        playBtn.innerText = "W GRZE";
      } else {
        status.innerText = "Błąd: Brak informacji o paczce do pobrania.";
        toggleInputs(false);
        checkInstallationAndUpdates(); // Spróbuj odświeżyć stan
      }
    } else if (action === "play") {
      await launchGame();
      playBtn.innerText = "W GRZE";
    } else if (action === "check") {
      checkInstallationAndUpdates();
      toggleInputs(false);
    }
  } catch (err) {
    console.error("Główny błąd:", err);
    // Po błędzie, odśwież stan przycisku, aby użytkownik mógł spróbować ponownie
    checkInstallationAndUpdates();
    toggleInputs(false);
  }
});

// Funkcja weryfikująca integralność plików przy starcie
function verifyIntegrity() {
  const versionsPath = path.join(rootPath, "versions");
  // Jeśli plik wersji istnieje (gra niby zainstalowana), ale brak folderu versions
  if (fs.existsSync(localVersionPath) && !fs.existsSync(versionsPath)) {
    try {
      fs.unlinkSync(localVersionPath);
      status.innerText = "Wykryto brak plików gry. Zaktualizowano status.";
      alert(
        "Wykryto uszkodzenie plików gry (brak folderu versions). Instalacja została zresetowana. Proszę zainstalować grę ponownie.",
      );
    } catch (e) {
      console.error("Błąd weryfikacji integralności:", e);
    }
  }
}

// --- OBSŁUGA AKTUALIZACJI LAUNCHERA ---
ipcRenderer.on("update-available", (event, version) => {
  updateText.innerText = `Dostępna aktualizacja v${version}!`;
  updateBtn.innerText = "Pobierz";
  updateNotification.style.display = "flex";

  updateBtn.onclick = () => {
    ipcRenderer.send("start-download");
    updateText.innerText = "Pobieranie...";
    updateBtn.disabled = true;
  };
});

ipcRenderer.on("update-downloaded", () => {
  updateText.innerText = "Aktualizacja gotowa!";
  updateBtn.innerText = "Zainstaluj i uruchom ponownie";
  updateBtn.disabled = false;
  updateBtn.onclick = () => {
    ipcRenderer.send("install-update");
  };
});

verifyIntegrity();
loadSession();
updateServerStatus();
setInterval(updateServerStatus, 60000); // Automatyczne odświeżanie co 60 sekund
