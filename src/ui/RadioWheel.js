export class RadioWheel {
  constructor(audioManager) {
    this.audio = audioManager;
    this.banner = document.getElementById('radio-banner');
    this.iconEl = this.banner ? this.banner.querySelector('.radio-icon') : null;
    this.stationText = document.getElementById('radio-station');
    this.trackText = document.getElementById('radio-track');
    this.hideTimeout = null;
    this.currentVehicle = null;

    if (this.audio) {
      this.audio.onRadioStatusChange = (station, mode) => {
        if (!this.currentVehicle || !station) return;
        // Update banner live badge if currently visible
        if (this.banner && this.banner.classList.contains('show')) {
          this.showBanner(station, mode, false);
        }
      };
    }
  }

  onEnterVehicle(vehicle) {
    if (!this.audio || !vehicle) return;
    this.currentVehicle = vehicle;

    // Assign a default/random station the first time the player enters a vehicle
    if (typeof vehicle.radioStationIndex !== 'number') {
      const activeCount = this.audio.getActiveStationCount();
      if (vehicle.isPolice) {
        vehicle.radioStationIndex = this.audio.getOffStationIndex(); // Police cruisers start with radio off (classic GTA)
      } else {
        vehicle.radioStationIndex = Math.floor(Math.random() * Math.max(1, activeCount));
      }
    }

    const station = this.audio.enterVehicleRadio(vehicle.radioStationIndex);
    if (station) {
      this.showBanner(station, this.audio.radioMode, true);
    }
  }

  onExitVehicle() {
    this.currentVehicle = null;
    if (this.audio) {
      this.audio.exitVehicleRadio();
    }
    this.hideBanner();
  }

  cycleStation() {
    if (!this.audio) return;
    const station = this.audio.nextRadioStation();
    if (this.currentVehicle) {
      this.currentVehicle.radioStationIndex = this.audio.currentStationIndex;
    }
    this.showBanner(station, this.audio.radioMode, true);
  }

  turnOff() {
    if (!this.audio) return;
    const station = this.audio.turnOffRadio();
    if (this.currentVehicle) {
      this.currentVehicle.radioStationIndex = this.audio.currentStationIndex;
    }
    this.showBanner(station, 'OFF', true);
  }

  showBanner(stationOrName, modeOrTrack = 'LIVE', resetTimer = true) {
    if (!this.banner) return;

    const isObj = typeof stationOrName === 'object' && stationOrName !== null;
    const stationName = isObj ? stationOrName.name : String(stationOrName);
    const isOff = isObj ? !!stationOrName.isOff : modeOrTrack === 'OFF';
    const baseTrack = isObj ? stationOrName.song : String(modeOrTrack || '');

    let statusLabel = '';
    if (isObj) {
      if (isOff || modeOrTrack === 'OFF') {
        statusLabel = 'PRESS [Q] TO TURN ON';
      } else if (modeOrTrack === 'LIVE') {
        statusLabel = `${baseTrack}  •  LIVE FM`;
      } else if (modeOrTrack === 'CONNECTING') {
        statusLabel = `${baseTrack}  •  TUNING FM...`;
      } else if (modeOrTrack === 'SYNTH') {
        statusLabel = `${baseTrack}  •  SYNTH FM`;
      } else {
        statusLabel = baseTrack;
      }
    } else {
      statusLabel = baseTrack;
    }

    if (this.iconEl) {
      this.iconEl.textContent = isOff ? '🔇' : '📻';
    }
    if (this.stationText) {
      this.stationText.innerText = stationName;
    }
    if (this.trackText) {
      this.trackText.innerText = statusLabel;
    }

    this.banner.classList.toggle('radio-off', isOff);
    this.banner.classList.toggle('radio-live', !isOff && modeOrTrack === 'LIVE');
    this.banner.classList.add('show');

    if (resetTimer) {
      if (this.hideTimeout) clearTimeout(this.hideTimeout);
      this.hideTimeout = setTimeout(() => {
        this.banner.classList.remove('show');
      }, 3400);
    }
  }

  hideBanner() {
    if (this.hideTimeout) {
      clearTimeout(this.hideTimeout);
      this.hideTimeout = null;
    }
    if (this.banner) {
      this.banner.classList.remove('show');
    }
  }
}
