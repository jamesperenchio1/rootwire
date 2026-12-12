import type { PartInput } from './types'

type Pin = PartInput['pins'][number]
const vcc = (name = 'VCC', minV = 3.3, maxV = 5.5): Pin => ({ name, role: 'vcc', minV, maxV })
const gnd = (name = 'GND'): Pin => ({ name, role: 'gnd' })
const i2c = (): Pin[] => [
  { name: 'SDA', role: 'i2c-sda' },
  { name: 'SCL', role: 'i2c-scl' },
]

// ---------------- Sensors ----------------

const sen0193: PartInput = {
  id: 'dfrobot-sen0193',
  name: 'Capacitive Soil Moisture Sensor v1.0',
  maker: 'DFRobot',
  model: 'SEN0193',
  category: 'sensor',
  pins: [vcc('VCC', 3.3, 5.5), gnd(), { name: 'AOUT', role: 'signal-out' }],
  channels: [
    { name: 'moisture', direction: 'out', kind: 'analog', unit: '%', min: 0, max: 100, pin: 'AOUT' },
  ],
  supply: { minV: 3.3, maxV: 5.5, typMa: 5 },
  physics: { airV_per_supplyV: 0.88, waterV_per_supplyV: 0.4 },
  quirks: [
    'Output falls as moisture rises: calibrate dry (air) and wet (water) readings per sensor.',
    'Seal the top edge and electronics; water ingress ruins the board.',
  ],
  datasheet: 'https://wiki.dfrobot.com/Capacitive_Soil_Moisture_Sensor_SKU_SEN0193',
  art: { style: 'probe', w: 23, h: 98, color: '#1B1B1B', label: 'SEN0193' },
}

const stemmaSoil: PartInput = {
  id: 'adafruit-4026',
  name: 'STEMMA Soil Sensor (I2C capacitive)',
  maker: 'Adafruit',
  model: '4026',
  category: 'sensor',
  pins: [vcc('VIN', 3, 5), gnd(), ...i2c()],
  channels: [
    { name: 'moisture', direction: 'out', kind: 'i2c', unit: '%', min: 0, max: 100 },
    { name: 'temperature', direction: 'out', kind: 'i2c', unit: '°C', min: -10, max: 60 },
  ],
  supply: { minV: 3, maxV: 5, typMa: 5 },
  i2cAddresses: [0x36],
  libraries: {
    arduino: 'Adafruit seesaw Library',
    micropython: 'seesaw',
    python: 'adafruit-circuitpython-seesaw',
  },
  datasheet: 'https://learn.adafruit.com/adafruit-stemma-soil-sensor-i2c-capacitive-moisture-sensor',
  art: { style: 'probe', w: 20, h: 85, color: '#1B1B1B', label: 'STEMMA' },
}

const sht45: PartInput = {
  id: 'sensirion-sht45',
  name: 'SHT45 Temperature & Humidity Sensor',
  maker: 'Sensirion',
  model: 'SHT45',
  category: 'sensor',
  pins: [vcc('VCC', 1.08, 3.6), gnd(), ...i2c()],
  channels: [
    { name: 'temperature', direction: 'out', kind: 'i2c', unit: '°C', min: -40, max: 125 },
    { name: 'humidity', direction: 'out', kind: 'i2c', unit: '%RH', min: 0, max: 100 },
  ],
  supply: { minV: 1.08, maxV: 3.6, typMa: 1 },
  i2cAddresses: [0x44],
  libraries: { arduino: 'Sensirion I2C SHT4x', micropython: 'sht4x', python: 'adafruit-circuitpython-sht4x' },
  quirks: ['3.6 V maximum: power from 3.3 V, not 5 V (breakouts with a regulator accept 5 V).'],
  datasheet: 'https://sensirion.com/products/catalog/SHT45',
  art: { style: 'module', w: 18, h: 18, color: '#1F3A93', label: 'SHT45' },
}

const bme280: PartInput = {
  id: 'bosch-bme280',
  name: 'BME280 Temperature, Humidity & Pressure (breakout)',
  maker: 'Bosch Sensortec',
  model: 'BME280',
  category: 'sensor',
  pins: [vcc('VIN', 3.3, 5), gnd(), ...i2c()],
  channels: [
    { name: 'temperature', direction: 'out', kind: 'i2c', unit: '°C', min: -40, max: 85 },
    { name: 'humidity', direction: 'out', kind: 'i2c', unit: '%RH', min: 0, max: 100 },
    { name: 'pressure', direction: 'out', kind: 'i2c', unit: 'hPa', min: 300, max: 1100 },
  ],
  supply: { minV: 3.3, maxV: 5, typMa: 1 },
  i2cAddresses: [0x76, 0x77],
  libraries: {
    arduino: 'Adafruit BME280 Library',
    micropython: 'bme280',
    python: 'adafruit-circuitpython-bme280',
  },
  datasheet: 'https://www.bosch-sensortec.com/products/environmental-sensors/humidity-sensors-bme280/',
  art: { style: 'module', w: 18, h: 15, color: '#6A1B9A', label: 'BME280' },
}

const scd41: PartInput = {
  id: 'sensirion-scd41',
  name: 'SCD41 CO₂, Temperature & Humidity Sensor',
  maker: 'Sensirion',
  model: 'SCD41',
  category: 'sensor',
  pins: [vcc('VCC', 2.4, 5.5), gnd(), ...i2c()],
  channels: [
    { name: 'co2', direction: 'out', kind: 'i2c', unit: 'ppm', min: 400, max: 5000 },
    { name: 'temperature', direction: 'out', kind: 'i2c', unit: '°C', min: -10, max: 60 },
    { name: 'humidity', direction: 'out', kind: 'i2c', unit: '%RH', min: 0, max: 100 },
  ],
  supply: { minV: 2.4, maxV: 5.5, typMa: 18 },
  i2cAddresses: [0x62],
  libraries: { arduino: 'Sensirion I2C SCD4x', micropython: 'scd4x', python: 'adafruit-circuitpython-scd4x' },
  quirks: [
    'Takes 5 s per reading in periodic mode; enable automatic self-calibration only with fresh-air exposure.',
  ],
  datasheet: 'https://sensirion.com/products/catalog/SCD41',
  art: { style: 'module', w: 22, h: 22, color: '#1B1B1B', label: 'SCD41' },
}

const bh1750: PartInput = {
  id: 'rohm-bh1750',
  name: 'BH1750FVI Ambient Light Sensor (breakout)',
  maker: 'ROHM',
  model: 'BH1750FVI',
  category: 'sensor',
  pins: [vcc('VCC', 3, 5), gnd(), ...i2c(), { name: 'ADDR', role: 'signal-in', external: true }],
  channels: [{ name: 'lux', direction: 'out', kind: 'i2c', unit: 'lx', min: 0, max: 65535 }],
  supply: { minV: 3, maxV: 5, typMa: 1 },
  i2cAddresses: [0x23, 0x5c],
  libraries: { arduino: 'BH1750', micropython: 'bh1750', python: 'adafruit-circuitpython-bh1750' },
  quirks: ['Measures lux, not PAR: Rootwire converts using the light source spectrum (approximate).'],
  art: { style: 'module', w: 19, h: 14, color: '#1F3A93', label: 'BH1750' },
}

const sq500: PartInput = {
  id: 'apogee-sq500',
  name: 'SQ-500 Full-Spectrum Quantum (PAR) Sensor',
  maker: 'Apogee Instruments',
  model: 'SQ-500-SS',
  category: 'sensor',
  pins: [vcc('V+', 5, 24), gnd(), { name: 'OUT', role: 'signal-out' }],
  channels: [
    { name: 'ppfd', direction: 'out', kind: 'analog', unit: 'µmol/m²/s', min: 0, max: 4000, pin: 'OUT' },
  ],
  supply: { minV: 5, maxV: 24, typMa: 1 },
  physics: { mvPerUmol: 0.01 },
  quirks: ['Analog 0-40 mV output: use an ADS1115 or similar high-resolution ADC.'],
  datasheet: 'https://www.apogeeinstruments.com/sq-500-ss-full-spectrum-quantum-sensor/',
  art: { style: 'probe', w: 24, h: 60, color: '#D9D9D9', label: 'SQ-500' },
}

const ds18b20: PartInput = {
  id: 'ds18b20-probe',
  name: 'DS18B20 Waterproof Temperature Probe',
  maker: 'Analog Devices (Maxim)',
  model: 'DS18B20',
  category: 'sensor',
  pins: [vcc('VDD', 3, 5.5), gnd(), { name: 'DQ', role: 'onewire' }],
  channels: [
    { name: 'temperature', direction: 'out', kind: 'onewire', unit: '°C', min: -55, max: 125, pin: 'DQ' },
  ],
  supply: { minV: 3, maxV: 5.5, typMa: 1.5 },
  needs: [{ kind: 'pullup', pin: 'DQ', note: '4.7 kΩ from DQ to VDD' }],
  libraries: { arduino: 'DallasTemperature', micropython: 'ds18x20', python: 'w1thermsensor' },
  datasheet: 'https://www.analog.com/en/products/ds18b20.html',
  art: { style: 'probe', w: 8, h: 90, color: '#9E9E9E', label: 'DS18B20' },
}

const ezo = (kind: 'ph' | 'ec' | 'rtd'): PartInput => {
  const meta = {
    ph: {
      name: 'EZO-pH Circuit + lab-grade pH probe',
      ch: 'ph',
      unit: 'pH',
      min: 0,
      max: 14,
      addr: 0x63,
      url: 'https://atlas-scientific.com/embedded-solutions/ezo-ph-circuit/',
    },
    ec: {
      name: 'EZO-EC Circuit + K 1.0 conductivity probe',
      ch: 'ec',
      unit: 'mS/cm',
      min: 0,
      max: 20,
      addr: 0x64,
      url: 'https://atlas-scientific.com/embedded-solutions/ezo-conductivity-circuit/',
    },
    rtd: {
      name: 'EZO-RTD Circuit + PT-1000 probe',
      ch: 'temperature',
      unit: '°C',
      min: -126,
      max: 1254,
      addr: 0x66,
      url: 'https://atlas-scientific.com/embedded-solutions/ezo-rtd-temperature-circuit/',
    },
  }[kind]
  return {
    id: `atlas-ezo-${kind}`,
    name: meta.name,
    maker: 'Atlas Scientific',
    model: `EZO-${kind === 'rtd' ? 'RTD' : kind === 'ec' ? 'EC' : 'pH'}`,
    category: 'sensor',
    pins: [vcc('VCC', 3.3, 5), gnd(), ...i2c()],
    channels: [
      { name: meta.ch, direction: 'out', kind: 'i2c', unit: meta.unit, min: meta.min, max: meta.max },
    ],
    supply: { minV: 3.3, maxV: 5, typMa: 15 },
    i2cAddresses: [meta.addr],
    libraries: { arduino: 'Ezo_I2c_lib', python: 'AtlasI2C' },
    quirks: [
      'Ships in UART mode: switch to I2C once (short PGND to TX at power-up, or send "I2C,<addr>").',
      'Use an electrically isolated carrier when more than one probe shares the same water.',
    ],
    datasheet: meta.url,
    art: { style: 'module', w: 14, h: 20, color: '#2B2B2B', label: `EZO ${kind.toUpperCase()}` },
  }
}

const gravityPh: PartInput = {
  id: 'dfrobot-sen0161-v2',
  name: 'Gravity Analog pH Sensor Kit V2',
  maker: 'DFRobot',
  model: 'SEN0161-V2',
  category: 'sensor',
  pins: [vcc('VCC', 3.3, 5.5), gnd(), { name: 'AOUT', role: 'signal-out' }],
  channels: [{ name: 'ph', direction: 'out', kind: 'analog', unit: 'pH', min: 0, max: 14, pin: 'AOUT' }],
  supply: { minV: 3.3, maxV: 5.5, typMa: 10 },
  physics: { v_at_ph7: 1.5, v_per_ph: -0.18 },
  quirks: ['Calibrate with pH 4.0 and 7.0 buffers; consumer-grade probe, replace yearly.'],
  datasheet: 'https://wiki.dfrobot.com/Gravity__Analog_pH_Sensor_Meter_Kit_V2_SKU_SEN0161-V2',
  art: { style: 'probe', w: 32, h: 42, color: '#1F3A93', label: 'pH V2' },
}

const gravityTds: PartInput = {
  id: 'dfrobot-sen0244',
  name: 'Gravity Analog TDS Sensor',
  maker: 'DFRobot',
  model: 'SEN0244',
  category: 'sensor',
  pins: [vcc('VCC', 3.3, 5.5), gnd(), { name: 'AOUT', role: 'signal-out' }],
  channels: [{ name: 'ec', direction: 'out', kind: 'analog', unit: 'mS/cm', min: 0, max: 2, pin: 'AOUT' }],
  supply: { minV: 3.3, maxV: 5.5, typMa: 6 },
  physics: { vFullScale: 2.3, ecFullScale: 2 },
  quirks: ['Range tops out near 1000 ppm (2 mS/cm): fine for leafy greens, low for fruiting crops.'],
  datasheet: 'https://wiki.dfrobot.com/Gravity__Analog_TDS_Sensor___Meter_For_Arduino_SKU__SEN0244',
  art: { style: 'module', w: 42, h: 32, color: '#1F3A93', label: 'TDS' },
}

const yfs201: PartInput = {
  id: 'yf-s201',
  name: 'YF-S201 Hall-Effect Water Flow Sensor (1/2")',
  maker: 'Generic',
  model: 'YF-S201',
  generic: true,
  category: 'sensor',
  pins: [vcc('VCC', 5, 18), gnd(), { name: 'OUT', role: 'signal-out' }],
  channels: [{ name: 'flow', direction: 'out', kind: 'digital', unit: 'L/min', min: 0, max: 30, pin: 'OUT' }],
  supply: { minV: 5, maxV: 18, typMa: 15 },
  physics: { pulsesPerLitre: 450 },
  quirks: ['Open-collector pulse output: needs a pull-up to the MCU logic voltage; ±10 % accuracy.'],
  needs: [{ kind: 'pullup', pin: 'OUT', note: '10 kΩ to MCU logic voltage' }],
  art: { style: 'module', w: 60, h: 35, color: '#1B1B1B', label: 'YF-S201' },
}

const jsnSr04t: PartInput = {
  id: 'jsn-sr04t',
  name: 'JSN-SR04T Waterproof Ultrasonic Distance Sensor',
  maker: 'Generic',
  model: 'JSN-SR04T',
  generic: true,
  category: 'sensor',
  pins: [vcc('5V', 3, 5.5), gnd(), { name: 'TRIG', role: 'signal-in' }, { name: 'ECHO', role: 'signal-out' }],
  channels: [
    { name: 'distance', direction: 'out', kind: 'digital', unit: 'cm', min: 20, max: 600, pin: 'ECHO' },
  ],
  supply: { minV: 3, maxV: 5.5, typMa: 8 },
  quirks: [
    'Blind zone of about 20 cm: mount the transducer at least 20 cm above the full level.',
    'ECHO is 5 V on 5 V supply: divide down for 3.3 V boards.',
  ],
  art: { style: 'module', w: 41, h: 28, color: '#1B5E20', label: 'SR04T' },
}

const floatSwitch: PartInput = {
  id: 'float-switch-vertical',
  name: 'Vertical Float Level Switch (reed, NO)',
  maker: 'Generic',
  model: 'PP vertical float switch',
  generic: true,
  category: 'sensor',
  pins: [
    { name: 'A', role: 'passive' },
    { name: 'B', role: 'passive' },
  ],
  channels: [{ name: 'level', direction: 'out', kind: 'digital', unit: 'on/off', min: 0, max: 1, pin: 'A' }],
  needs: [{ kind: 'pullup', pin: 'A', note: 'use INPUT_PULLUP on the MCU pin' }],
  art: { style: 'switch', w: 16, h: 60, color: '#ECEFF1', label: 'FLOAT' },
}

// ---------------- Drivers ----------------

const relay1ch: PartInput = {
  id: 'relay-module-1ch-5v',
  name: '1-Channel 5 V Relay Module (Songle SRD-05VDC-SL-C)',
  maker: 'Songle (relay)',
  model: 'SRD-05VDC-SL-C module',
  category: 'driver',
  pins: [
    vcc('VCC', 4.5, 5.5),
    gnd(),
    { name: 'IN', role: 'signal-in' },
    { name: 'COM', role: 'contact-com' },
    { name: 'NO', role: 'contact-no' },
    { name: 'NC', role: 'contact-nc' },
  ],
  channels: [{ name: 'switch', direction: 'in', kind: 'digital', unit: 'on/off', min: 0, max: 1, pin: 'IN' }],
  supply: { minV: 4.5, maxV: 5.5, typMa: 72 },
  switching: { maxV: 30, maxA: 10, ac: true, dc: true, minControlV: 2.5, activeLow: false },
  quirks: [
    'Contacts are rated 10 A at 250 VAC on paper, but these hobby modules are only safe for low-voltage DC loads here; use an enclosed, certified relay or SSR for mains.',
    'Coil needs 5 V on VCC even when IN is driven from a 3.3 V board.',
  ],
  art: { style: 'relay', w: 26, h: 50, color: '#1E3A8A', label: 'RELAY' },
}

const crydom: PartInput = {
  id: 'crydom-d2425',
  name: 'D2425 Panel-Mount Solid-State Relay (25 A, 240 VAC)',
  maker: 'Sensata Crydom',
  model: 'D2425',
  category: 'driver',
  pins: [
    { name: 'IN+', role: 'signal-in' },
    { name: 'IN-', role: 'gnd' },
    { name: 'L1', role: 'ac-in-l', mains: true },
    { name: 'T2', role: 'ac-out-l', mains: true },
  ],
  channels: [
    { name: 'switch', direction: 'in', kind: 'digital', unit: 'on/off', min: 0, max: 1, pin: 'IN+' },
  ],
  switching: { maxV: 280, maxA: 25, ac: true, dc: false, minControlV: 3 },
  needs: [
    { kind: 'fuse', note: 'Fuse the line conductor ahead of the SSR, sized to the load.' },
    { kind: 'rcd', note: '30 mA RCD/GFCI protection on the circuit.' },
    { kind: 'enclosure', note: 'Mount on a heatsink inside a closed, earthed enclosure.' },
  ],
  quirks: [
    'Derate above 40 °C and always use a heatsink above ~5 A.',
    'AC only: zero-cross switching, will not switch DC.',
  ],
  datasheet: 'https://www.sensata.com/products/relays/crydom-d2425',
  art: { style: 'ssr', w: 45, h: 58, color: '#202020', label: 'D2425' },
}

const irlz44n: PartInput = {
  id: 'irlz44n',
  name: 'IRLZ44N Logic-Level N-Channel MOSFET',
  maker: 'Infineon',
  model: 'IRLZ44NPBF',
  category: 'driver',
  pins: [
    { name: 'G', role: 'gate' },
    { name: 'D', role: 'drain' },
    { name: 'S', role: 'source' },
  ],
  channels: [{ name: 'pwm', direction: 'in', kind: 'pwm', unit: '%', min: 0, max: 100, pin: 'G' }],
  switching: { maxV: 55, maxA: 10, ac: false, dc: true, minControlV: 3.3 },
  needs: [
    { kind: 'gate-pulldown', pin: 'G', note: '10 kΩ gate-to-source so the load stays off during boot' },
    { kind: 'flyback', note: 'Diode across inductive loads (fans, pumps, valves)' },
  ],
  quirks: ['At 3.3 V gate drive it is only partially enhanced: keep loads under ~3 A or use a gate driver.'],
  datasheet: 'https://www.infineon.com/cms/en/product/power/mosfet/n-channel/irlz44n/',
  art: { style: 'passive', w: 10, h: 15, color: '#1B1B1B', label: 'IRLZ44N' },
}

// ---------------- Actuators ----------------

const submersible: PartInput = {
  id: 'pump-12v-submersible',
  name: '12 V DC Brushless Submersible Pump (≈500 L/h, 3 m head)',
  maker: 'Generic',
  model: 'DC40-1250 class',
  generic: true,
  category: 'actuator',
  pins: [
    { name: '+', role: 'load+' },
    { name: '-', role: 'load-' },
  ],
  load: { volts: 12, amps: 0.6, inductive: true },
  physics: { flowLpm: 8, headM: 3 },
  quirks: ['Brushless DC: no flyback needed (driver is internal); never run dry.'],
  art: { style: 'pump', w: 40, h: 40, color: '#263238', label: 'PUMP' },
}

const kamoer: PartInput = {
  id: 'kamoer-nkp-12v',
  name: 'NKP Peristaltic Dosing Pump, 12 V DC',
  maker: 'Kamoer',
  model: 'NKP-DC-S10B',
  category: 'actuator',
  pins: [
    { name: '+', role: 'load+' },
    { name: '-', role: 'load-' },
  ],
  load: { volts: 12, amps: 0.25, inductive: true },
  physics: { flowMlPerS: 1.2 },
  needs: [{ kind: 'flyback', note: 'Brushed motor: add a 1N4007 across the terminals when MOSFET-driven' }],
  quirks: ['Calibrate mL/s with a measuring cylinder; tubing wears and flow drifts.'],
  datasheet: 'https://www.kamoer.com/',
  art: { style: 'pump', w: 32, h: 48, color: '#ECEFF1', label: 'NKP' },
}

const airPump: PartInput = {
  id: 'air-pump-12v',
  name: '12 V DC Diaphragm Air Pump (≈3 L/min)',
  maker: 'Generic',
  model: '12 V diaphragm air pump',
  generic: true,
  category: 'actuator',
  pins: [
    { name: '+', role: 'load+' },
    { name: '-', role: 'load-' },
  ],
  load: { volts: 12, amps: 0.3, inductive: true },
  physics: { airLpm: 3 },
  art: { style: 'pump', w: 45, h: 30, color: '#37474F', label: 'AIR' },
}

const solenoid: PartInput = {
  id: 'solenoid-valve-12v-nc',
  name: '12 V DC Normally-Closed Solenoid Valve (1/2")',
  maker: 'Generic',
  model: '1/2" NC plastic solenoid valve, 12 V',
  generic: true,
  category: 'actuator',
  pins: [
    { name: '+', role: 'load+' },
    { name: '-', role: 'load-' },
  ],
  load: { volts: 12, amps: 0.5, inductive: true },
  physics: { flowLpm: 10, minPressureBar: 0.2 },
  needs: [{ kind: 'flyback', note: '1N4007 across the coil (cathode to +)' }],
  quirks: ['Needs about 0.2 bar of pressure to seal and open properly: not for gravity-fed barrels.'],
  art: { style: 'valve', w: 55, h: 45, color: '#ECEFF1', label: 'VALVE' },
}

const fan120: PartInput = {
  id: 'fan-12v-120mm',
  name: '120 mm 12 V DC Fan',
  maker: 'Noctua',
  model: 'NF-P12 redux-1700',
  category: 'actuator',
  pins: [
    { name: '+', role: 'load+' },
    { name: '-', role: 'load-' },
  ],
  load: { volts: 12, amps: 0.08, inductive: true },
  physics: { airflowM3h: 120 },
  datasheet: 'https://noctua.at/en/nf-p12-redux-1700-pwm',
  art: { style: 'fan', w: 60, h: 60, color: '#5D4037', label: 'FAN' },
}

const ledStrip: PartInput = {
  id: 'led-grow-strip-12v',
  name: '12 V Full-Spectrum LED Grow Bar (≈30 W)',
  maker: 'Generic',
  model: '12 V full-spectrum LED bar, 30 W',
  generic: true,
  category: 'actuator',
  pins: [
    { name: '+', role: 'load+' },
    { name: '-', role: 'load-' },
  ],
  load: { volts: 12, amps: 2.5 },
  physics: { watts: 30, ppfUmolPerS: 66, efficacyUmolPerJ: 2.2 },
  art: { style: 'light', w: 120, h: 14, color: '#F5F5F5', label: 'LED 30W' },
}

const heater: PartInput = {
  id: 'heater-fan-2kw',
  name: '2 kW Fan Heater (230 VAC, IPX4)',
  maker: 'Generic',
  model: '2 kW IPX4 greenhouse fan heater',
  generic: true,
  category: 'actuator',
  pins: [
    { name: 'L', role: 'ac-l', mains: true },
    { name: 'N', role: 'ac-n', mains: true },
    { name: 'PE', role: 'ac-pe', mains: true },
  ],
  load: { volts: 230, amps: 8.7, ac: true },
  physics: { watts: 2000 },
  needs: [{ kind: 'rcd', note: 'Wet location: 30 mA RCD/GFCI mandatory.' }],
  art: { style: 'heater', w: 70, h: 60, color: '#B0BEC5', label: '2 kW' },
}

// ---------------- Power & protection ----------------

const lrs = (amps: number, volts: number, watts: number): PartInput => ({
  id: `meanwell-lrs-${watts}-${volts}`,
  name: `LRS-${watts}-${volts} Enclosed Power Supply (${volts} V ${amps} A)`,
  maker: 'MEAN WELL',
  model: `LRS-${watts}-${volts}`,
  category: 'power',
  pins: [
    { name: 'L', role: 'ac-in-l', mains: true, external: true },
    { name: 'N', role: 'ac-in-n', mains: true, external: true },
    { name: 'PE', role: 'ac-pe', mains: true, external: true },
    { name: 'V+', role: 'supply+' },
    { name: 'V-', role: 'supply-' },
  ],
  output: { volts, amps, mainsInput: true },
  needs: [{ kind: 'enclosure', note: 'Mains terminals must be covered; mount out of splash range.' }],
  datasheet: `https://www.meanwell.com/Upload/PDF/LRS-${watts}/LRS-${watts}-SPEC.PDF`,
  art: { style: 'psu', w: 99, h: 82, color: '#C0C4C8', label: `LRS-${watts}-${volts}` },
})

const buck: PartInput = {
  id: 'buck-lm2596',
  name: 'LM2596 Adjustable Buck Converter Module',
  maker: 'Texas Instruments (IC)',
  model: 'LM2596 module',
  generic: true,
  category: 'power',
  pins: [
    { name: 'IN+', role: 'vcc', minV: 4.5, maxV: 40 },
    { name: 'IN-', role: 'gnd' },
    { name: 'OUT+', role: 'supply+' },
    { name: 'OUT-', role: 'supply-' },
  ],
  output: { volts: 5, amps: 2, mainsInput: false },
  quirks: ['Set the output to 5.0 V with a multimeter before connecting a board.'],
  art: { style: 'module', w: 43, h: 21, color: '#1E3A8A', label: 'LM2596' },
}

const fuse: PartInput = {
  id: 'fuse-holder-inline',
  name: 'Inline Fuse Holder (5×20 mm, rated 250 VAC)',
  maker: 'Littelfuse',
  model: '150 series holder',
  category: 'protection',
  pins: [
    { name: '1', role: 'passive', mains: true },
    { name: '2', role: 'passive', mains: true },
  ],
  physics: { ratingA: 10 },
  art: { style: 'passive', w: 40, h: 10, color: '#212121', label: 'FUSE' },
}

const fuse12: PartInput = {
  id: 'fuse-12v-inline',
  name: 'Inline Blade Fuse Holder (12 V DC)',
  maker: 'Generic',
  model: 'ATC/ATO blade fuse holder',
  generic: true,
  category: 'protection',
  pins: [
    { name: '1', role: 'passive' },
    { name: '2', role: 'passive' },
  ],
  physics: { ratingA: 5 },
  art: { style: 'passive', w: 30, h: 12, color: '#D84315', label: 'FUSE' },
}

const rcd: PartInput = {
  id: 'rcd-30ma',
  name: '30 mA RCD / GFCI (2-pole)',
  maker: 'Generic',
  model: '2P 30 mA RCD (IEC 61008) or GFCI receptacle (UL 943)',
  generic: true,
  category: 'protection',
  pins: [
    { name: 'L_IN', role: 'ac-in-l', mains: true },
    { name: 'N_IN', role: 'ac-in-n', mains: true },
    { name: 'L_OUT', role: 'ac-out-l', mains: true },
    { name: 'N_OUT', role: 'ac-out-n', mains: true },
  ],
  art: { style: 'mains', w: 36, h: 85, color: '#F5F5F5', label: 'RCD 30mA' },
}

const mainsInlet: PartInput = {
  id: 'mains-inlet',
  name: 'Mains Supply (plug / installer connection)',
  maker: 'Installer',
  model: 'Mains supply point',
  generic: true,
  category: 'power',
  pins: [
    { name: 'L', role: 'ac-l', mains: true },
    { name: 'N', role: 'ac-n', mains: true },
    { name: 'PE', role: 'ac-pe', mains: true },
  ],
  art: { style: 'mains', w: 40, h: 40, color: '#FAFAFA', label: 'MAINS' },
}

// ---------------- Passives, display, comms, camera ----------------

const resistor = (ohms: number, label: string): PartInput => ({
  id: `resistor-${label.toLowerCase()}`,
  name: `${label}Ω Resistor (¼ W)`,
  maker: 'Generic',
  model: `${label}Ω metal film`,
  generic: true,
  category: 'passive',
  pins: [
    { name: '1', role: 'passive' },
    { name: '2', role: 'passive' },
  ],
  physics: { ohms },
  art: { style: 'passive', w: 12, h: 4, color: '#D7C9A3', label },
})

const diode: PartInput = {
  id: 'diode-1n4007',
  name: '1N4007 Rectifier Diode (flyback)',
  maker: 'onsemi',
  model: '1N4007',
  category: 'passive',
  pins: [
    { name: 'A', role: 'anode' },
    { name: 'K', role: 'cathode' },
  ],
  art: { style: 'passive', w: 10, h: 4, color: '#1B1B1B', label: '1N4007' },
}

const ds3231: PartInput = {
  id: 'ds3231-rtc',
  name: 'DS3231 Precision RTC Module',
  maker: 'Analog Devices (Maxim)',
  model: 'DS3231',
  category: 'comms',
  pins: [vcc('VCC', 2.3, 5.5), gnd(), ...i2c()],
  supply: { minV: 2.3, maxV: 5.5, typMa: 1 },
  i2cAddresses: [0x68],
  libraries: { arduino: 'RTClib', micropython: 'ds3231', python: 'adafruit-circuitpython-ds3231' },
  quirks: ['Keeps schedules on time when Wi-Fi/NTP is unavailable: recommended for local-first builds.'],
  datasheet: 'https://www.analog.com/en/products/ds3231.html',
  art: { style: 'module', w: 38, h: 22, color: '#1E3A8A', label: 'DS3231' },
}

const oled: PartInput = {
  id: 'ssd1306-oled',
  name: '0.96" 128×64 OLED Display (SSD1306, I2C)',
  maker: 'Solomon Systech (driver)',
  model: 'SSD1306 0.96" module',
  generic: true,
  category: 'display',
  pins: [vcc('VCC', 3.3, 5), gnd(), ...i2c()],
  supply: { minV: 3.3, maxV: 5, typMa: 20 },
  i2cAddresses: [0x3c],
  libraries: {
    arduino: 'Adafruit SSD1306',
    micropython: 'ssd1306',
    python: 'adafruit-circuitpython-ssd1306',
  },
  art: { style: 'display', w: 27, h: 27, color: '#1B1B1B', label: 'OLED' },
}

const max485: PartInput = {
  id: 'max485-module',
  name: 'MAX485 RS-485 Transceiver Module',
  maker: 'Analog Devices (Maxim)',
  model: 'MAX485 module',
  generic: true,
  category: 'comms',
  pins: [
    vcc('VCC', 4.75, 5.25),
    gnd(),
    { name: 'DI', role: 'uart-rx' },
    { name: 'RO', role: 'uart-tx' },
    { name: 'DE', role: 'signal-in' },
    { name: 'RE', role: 'signal-in' },
    { name: 'A', role: 'passive', external: true },
    { name: 'B', role: 'passive', external: true },
  ],
  supply: { minV: 4.75, maxV: 5.25, typMa: 1 },
  quirks: ['5 V part: RO needs a divider on 3.3 V boards. Terminate long Modbus runs with 120 Ω.'],
  art: { style: 'module', w: 44, h: 14, color: '#1E3A8A', label: 'MAX485' },
}

const piCam3: PartInput = {
  id: 'rpi-camera-module-3',
  name: 'Camera Module 3 (12 MP, autofocus)',
  maker: 'Raspberry Pi',
  model: 'Camera Module 3',
  category: 'camera',
  pins: [{ name: 'CSI', role: 'passive', external: true }],
  channels: [{ name: 'image', direction: 'out', kind: 'digital', unit: 'jpeg', min: 0, max: 1 }],
  quirks: ['Connects by ribbon cable to a Raspberry Pi CSI port, not to GPIO.'],
  datasheet: 'https://www.raspberrypi.com/products/camera-module-3/',
  art: { style: 'camera', w: 25, h: 24, color: '#2E7D32', label: 'CAM 3' },
}

const pwmTo010v: PartInput = {
  id: 'pwm-to-0-10v',
  name: 'PWM to 0-10 V Converter Module (for dimmable drivers)',
  maker: 'Generic',
  model: 'PWM-to-0-10V module',
  generic: true,
  category: 'driver',
  pins: [
    vcc('VCC', 12, 30),
    gnd(),
    { name: 'PWM', role: 'signal-in' },
    { name: 'VOUT', role: 'signal-out' },
    { name: 'AGND', role: 'gnd' },
  ],
  channels: [{ name: 'pwm', direction: 'in', kind: 'pwm', unit: '%', min: 0, max: 100, pin: 'PWM' }],
  supply: { minV: 12, maxV: 30, typMa: 10 },
  quirks: ['Feeds the DIM+/DIM- input of drivers such as MEAN WELL HLG-B or XLG series.'],
  art: { style: 'module', w: 32, h: 25, color: '#1E3A8A', label: '0-10V' },
}

const hlg: PartInput = {
  id: 'meanwell-hlg-240h-c-b',
  name: 'HLG-240H-C1400B Dimmable LED Driver + full-spectrum LED board',
  maker: 'MEAN WELL',
  model: 'HLG-240H-C1400B',
  category: 'actuator',
  pins: [
    { name: 'L', role: 'ac-l', mains: true, external: true },
    { name: 'N', role: 'ac-n', mains: true, external: true },
    { name: 'DIM+', role: 'signal-in' },
    { name: 'DIM-', role: 'gnd' },
  ],
  channels: [],
  load: { volts: 230, amps: 1.1, ac: true },
  physics: { watts: 240, ppfUmolPerS: 650, efficacyUmolPerJ: 2.7 },
  needs: [{ kind: 'enclosure', note: 'Mains wiring by a qualified person; driver is IP67 rated.' }],
  datasheet: 'https://www.meanwell.com/Upload/PDF/HLG-240H-C/HLG-240H-C-SPEC.PDF',
  art: { style: 'light', w: 160, h: 30, color: '#ECEFF1', label: 'HLG 240W' },
}

// ---------------- Added for smart parts (M2a) ----------------

const dht22: PartInput = {
  id: 'dht22',
  name: 'DHT22 / AM2302 Temperature & Humidity Sensor',
  maker: 'Aosong',
  model: 'AM2302 (DHT22)',
  category: 'sensor',
  pins: [vcc('VCC', 3.3, 5.5), { name: 'DATA', role: 'signal-out' }, gnd()],
  channels: [
    { name: 'temperature', direction: 'out', kind: 'digital', unit: '°C', min: -40, max: 80, pin: 'DATA' },
    { name: 'humidity', direction: 'out', kind: 'digital', unit: '%RH', min: 0, max: 100, pin: 'DATA' },
  ],
  supply: { minV: 3.3, maxV: 5.5, typMa: 1.5 },
  needs: [{ kind: 'pullup', pin: 'DATA', note: '10 kΩ from DATA to VCC (built in on 3-pin modules)' }],
  quirks: ['Read at most once every 2 seconds.', 'Keep out of direct sun and spray: shade it at plant height.'],
  libraries: { arduino: 'DHT sensor library', micropython: 'dht' },
  art: { style: 'module', w: 15, h: 25, color: '#EEEEEE', label: 'DHT22' },
}

const rainSensor: PartInput = {
  id: 'yl-83-rain',
  name: 'Rain Sensor Board with Comparator (YL-83 style)',
  maker: 'Generic',
  model: 'YL-83 / FC-37',
  generic: true,
  category: 'sensor',
  pins: [vcc('VCC', 3.3, 5.5), gnd(), { name: 'AO', role: 'signal-out' }, { name: 'DO', role: 'signal-out' }],
  channels: [
    { name: 'rain', direction: 'out', kind: 'analog', unit: '%', min: 0, max: 100, pin: 'AO' },
    { name: 'raining', direction: 'out', kind: 'digital', unit: 'on/off', min: 0, max: 1, pin: 'DO' },
  ],
  supply: { minV: 3.3, maxV: 5.5, typMa: 8 },
  quirks: ['The bare traces corrode: power it only when you read it, or use a coated board.', 'Tilt the plate slightly so drops run off.'],
  art: { style: 'module', w: 54, h: 40, color: '#1B1B1B', label: 'RAIN' },
}

const diaphragmPump: PartInput = {
  id: 'pump-diaphragm-12v',
  name: '12 V DC Inline Diaphragm Pump (≈4 L/min, self-priming)',
  maker: 'Generic',
  model: 'DP-385 class',
  generic: true,
  category: 'actuator',
  pins: [
    { name: '+', role: 'load+' },
    { name: '-', role: 'load-' },
  ],
  load: { volts: 12, amps: 1.5, inductive: true },
  physics: { flowLpm: 4, headM: 20 },
  needs: [{ kind: 'flyback', note: 'Brushed motor: 1N4007 across the pump terminals.' }],
  quirks: ['Self-priming: sits on the ground beside the tank and sucks water up.', 'Do not run dry for long.'],
  art: { style: 'pump', w: 120, h: 50, color: '#1B1B1B', label: 'DIAPHRAGM' },
}

const enclosure: PartInput = {
  id: 'enclosure-ip65',
  name: 'Weatherproof Enclosure (IP65, clear lid)',
  maker: 'Generic',
  model: '320 × 220 × 130 mm',
  generic: true,
  category: 'structure',
  pins: [],
  quirks: ['Keeps splashes off the electronics. Drill the cable holes at the bottom and use glands.'],
  art: { style: 'module', w: 320, h: 220, color: '#9AA0A6', label: 'IP65' },
}

export const parts: PartInput[] = [
  dht22,
  rainSensor,
  diaphragmPump,
  enclosure,
  sen0193,
  stemmaSoil,
  sht45,
  bme280,
  scd41,
  bh1750,
  sq500,
  ds18b20,
  ezo('ph'),
  ezo('ec'),
  ezo('rtd'),
  gravityPh,
  gravityTds,
  yfs201,
  jsnSr04t,
  floatSwitch,
  relay1ch,
  crydom,
  irlz44n,
  pwmTo010v,
  submersible,
  kamoer,
  airPump,
  solenoid,
  fan120,
  ledStrip,
  hlg,
  heater,
  lrs(4.2, 12, 50),
  lrs(4.5, 24, 100),
  buck,
  fuse,
  fuse12,
  rcd,
  mainsInlet,
  resistor(4700, '4K7'),
  resistor(10000, '10K'),
  resistor(220, '220'),
  diode,
  ds3231,
  oled,
  max485,
  piCam3,
]
