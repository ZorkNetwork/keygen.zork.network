(function () {
  "use strict";

  var HARDENED = 0x80000000;
  var NETWORKS = {
    main: { hrp: "zork", coinType: 240079435, extPrvVersion: [0x04, 0x88, 0xad, 0xe4], wifPrefix: 0xa7 },
    test: { hrp: "zorktest", coinType: 1, extPrvVersion: [0x04, 0x35, 0x83, 0x94], wifPrefix: 0xef },
    regtest: { hrp: "zorksim", coinType: 1, extPrvVersion: [0x04, 0x35, 0x83, 0x94], wifPrefix: 0xef }
  };
  var BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  var curveN = EllipticCurve.getSECCurveByName("secp256k1").getN();
  var mnemonicEngine = new Mnemonic("english");
  var appState = {
    mnemonic: ""
  };
  var seeder = {
    seedLimit: 200,
    seedCount: 0,
    lastInputTime: 0,
    active: true
  };

  function bytesToHex(bytes) {
    return Crypto.util.bytesToHex(bytes);
  }

  function hexToBytes(hex) {
    return Crypto.util.hexToBytes(hex);
  }

  function ser32(i) {
    return [(i >>> 24) & 0xff, (i >>> 16) & 0xff, (i >>> 8) & 0xff, i & 0xff];
  }

  function bigIntTo32Bytes(bn) {
    var bytes = bn.toByteArrayUnsigned();
    while (bytes.length < 32) bytes.unshift(0);
    if (bytes.length > 32) bytes = bytes.slice(bytes.length - 32);
    return bytes;
  }

  function hmacSha512Bytes(keyBytes, dataBytes) {
    var keyBits = sjcl.codec.hex.toBits(bytesToHex(keyBytes));
    var dataBits = sjcl.codec.hex.toBits(bytesToHex(dataBytes));
    var mac = new sjcl.misc.hmac(keyBits, sjcl.hash.sha512);
    var outBits = mac.encrypt(dataBits);
    return hexToBytes(sjcl.codec.hex.fromBits(outBits));
  }

  function sha256d(bytes) {
    var first = Crypto.SHA256(bytes, { asBytes: true });
    return Crypto.SHA256(first, { asBytes: true });
  }

  function getCompressedPubkey(privBigInt) {
    var key = new Bitcoin.ECKey(privBigInt);
    key.setCompressed(true);
    return key.getPub();
  }

  function deriveMaster(seedHex) {
    var i = hmacSha512Bytes(Crypto.charenc.UTF8.stringToBytes("Bitcoin seed"), hexToBytes(seedHex));
    return {
      key: BigInteger.fromByteArrayUnsigned(i.slice(0, 32)),
      chainCode: i.slice(32, 64),
      depth: 0,
      parentFingerprint: [0, 0, 0, 0],
      childNumber: 0
    };
  }

  function deriveChild(node, index) {
    var data;
    if (index >= HARDENED) {
      data = [0].concat(bigIntTo32Bytes(node.key)).concat(ser32(index));
    } else {
      data = getCompressedPubkey(node.key).concat(ser32(index));
    }
    var i = hmacSha512Bytes(node.chainCode, data);
    var il = BigInteger.fromByteArrayUnsigned(i.slice(0, 32));
    var childKey = il.add(node.key).mod(curveN);
    var parentPub = getCompressedPubkey(node.key);
    var parentFingerprint = Bitcoin.Util.sha256ripe160(parentPub).slice(0, 4);
    return {
      key: childKey,
      chainCode: i.slice(32, 64),
      depth: node.depth + 1,
      parentFingerprint: parentFingerprint,
      childNumber: index
    };
  }

  function derivePath(seedHex, path) {
    var node = deriveMaster(seedHex);
    var parts = path.split("/");
    for (var p = 1; p < parts.length; p++) {
      var part = parts[p];
      var hardened = /'$/.test(part);
      var idx = parseInt(part.replace("'", ""), 10);
      if (hardened) idx += HARDENED;
      node = deriveChild(node, idx);
    }
    return node;
  }

  function convertBits(data, fromBits, toBits, pad) {
    var acc = 0;
    var bits = 0;
    var ret = [];
    var maxv = (1 << toBits) - 1;
    for (var i = 0; i < data.length; i++) {
      var value = data[i];
      if (value < 0 || (value >> fromBits) !== 0) return null;
      acc = (acc << fromBits) | value;
      bits += fromBits;
      while (bits >= toBits) {
        bits -= toBits;
        ret.push((acc >> bits) & maxv);
      }
    }
    if (pad) {
      if (bits > 0) ret.push((acc << (toBits - bits)) & maxv);
    } else if (bits >= fromBits || ((acc << (toBits - bits)) & maxv)) {
      return null;
    }
    return ret;
  }

  function bech32Polymod(values) {
    var gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    var chk = 1;
    for (var p = 0; p < values.length; p++) {
      var top = chk >> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ values[p];
      for (var i = 0; i < 5; i++) {
        if ((top >> i) & 1) chk ^= gen[i];
      }
    }
    return chk;
  }

  function bech32HrpExpand(hrp) {
    var ret = [];
    for (var i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) >> 5);
    ret.push(0);
    for (var j = 0; j < hrp.length; j++) ret.push(hrp.charCodeAt(j) & 31);
    return ret;
  }

  function bech32CreateChecksum(hrp, data) {
    var values = bech32HrpExpand(hrp).concat(data).concat([0, 0, 0, 0, 0, 0]);
    var mod = bech32Polymod(values) ^ 1;
    var ret = [];
    for (var p = 0; p < 6; p++) ret.push((mod >> (5 * (5 - p))) & 31);
    return ret;
  }

  function bech32Encode(hrp, data) {
    var combined = data.concat(bech32CreateChecksum(hrp, data));
    var out = hrp + "1";
    for (var i = 0; i < combined.length; i++) out += BECH32_CHARSET.charAt(combined[i]);
    return out;
  }

  function generateP2WPKHAddress(privBigInt, hrp) {
    var pub = getCompressedPubkey(privBigInt);
    var keyhash = Bitcoin.Util.sha256ripe160(pub);
    var data = [0].concat(convertBits(keyhash, 8, 5, true));
    return bech32Encode(hrp, data);
  }

  function getInitialEntropyBytes() {
    SecureRandom.seedTime();
    // Use the live pool so each seeding cycle actually changes entropy-derived outputs.
    var pool = SecureRandom.pool;
    return pool.slice(0);
  }

  function takeCenterBytes(bytes, wantedLen) {
    var start = Math.floor((bytes.length - wantedLen) / 2);
    return bytes.slice(start, start + wantedLen);
  }

  function buildPath(network) {
    var coinType = NETWORKS[network].coinType;
    return "m/84'/" + coinType + "'/0'/0/0";
  }

  function serializeExtendedPrivateKey(node, network) {
    var version = NETWORKS[network].extPrvVersion.slice(0);
    var raw = []
      .concat(version)
      .concat([node.depth & 0xff])
      .concat(node.parentFingerprint)
      .concat(ser32(node.childNumber))
      .concat(node.chainCode)
      .concat([0x00])
      .concat(bigIntTo32Bytes(node.key));
    var checksum = sha256d(raw).slice(0, 4);
    return Bitcoin.Base58.encode(raw.concat(checksum));
  }

  function serializeWifPrivateKey(node, network) {
    var raw = [NETWORKS[network].wifPrefix]
      .concat(bigIntTo32Bytes(node.key))
      .concat([0x01]); // compressed key marker
    var checksum = sha256d(raw).slice(0, 4);
    return Bitcoin.Base58.encode(raw.concat(checksum));
  }

  function mnemonicWordsLowercased(raw) {
    var words = mnemonicEngine.splitWords(raw);
    for (var i = 0; i < words.length; i++) {
      words[i] = words[i].toLowerCase();
    }
    return words;
  }

  function canonicalMnemonicFromRaw(raw) {
    return mnemonicEngine.joinWords(mnemonicWordsLowercased(raw));
  }

  function setMnemonicError(message) {
    var el = document.getElementById("mnemonicError");
    el.textContent = message || "";
  }

  function clearDerivedDisplay() {
    document.getElementById("path").textContent = "";
    document.getElementById("address").textContent = "";
    document.getElementById("extendedPrivateKey").value = "";
    document.getElementById("regularPrivateKey").value = "";
    var canvas = document.getElementById("qr");
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  function syncWordCountSelect(wordCount) {
    var select = document.getElementById("wordCount");
    if (wordCount === 12 || wordCount === 24) {
      select.value = String(wordCount);
    }
  }

  function renderQr(text) {
    var qr;
    for (var typeNum = 1; typeNum <= 12; typeNum++) {
      try {
        qr = new QRCode(typeNum, QRCode.ErrorCorrectLevel.M);
        qr.addData(text);
        qr.make();
        break;
      } catch (e) {
        qr = null;
      }
    }
    if (!qr) throw new Error("Unable to generate QR for address");

    var canvas = document.getElementById("qr");
    var ctx = canvas.getContext("2d");
    var count = qr.getModuleCount();
    var scale = Math.floor(Math.min(canvas.width, canvas.height) / count);
    var size = count * scale;
    var offsetX = Math.floor((canvas.width - size) / 2);
    var offsetY = Math.floor((canvas.height - size) / 2);

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#000000";
    for (var r = 0; r < count; r++) {
      for (var c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          ctx.fillRect(offsetX + c * scale, offsetY + r * scale, scale, scale);
        }
      }
    }
  }

  function updateAddressFromCurrentMnemonic(options) {
    options = options || {};
    var raw = document.getElementById("mnemonic").value;
    var mnemonic = canonicalMnemonicFromRaw(raw);

    if (!mnemonic) {
      setMnemonicError("");
      clearDerivedDisplay();
      appState.mnemonic = "";
      return;
    }

    if (!mnemonicEngine.check(mnemonic)) {
      setMnemonicError("Invalid BIP39 mnemonic (unknown words or bad checksum).");
      clearDerivedDisplay();
      appState.mnemonic = "";
      return;
    }

    setMnemonicError("");
    if (options.normalizeTextarea) {
      document.getElementById("mnemonic").value = mnemonic;
      syncWordCountSelect(mnemonicEngine.splitWords(mnemonic).length);
    }

    appState.mnemonic = mnemonic;
    var network = document.getElementById("network").value;
    var passphrase = document.getElementById("passphrase").value || "";
    var seedHex = mnemonicEngine.toSeed(mnemonic, passphrase);
    var path = buildPath(network);
    var child = derivePath(seedHex, path);
    var address = generateP2WPKHAddress(child.key, NETWORKS[network].hrp);
    var xprv = serializeExtendedPrivateKey(child, network);
    var wif = serializeWifPrivateKey(child, network);

    document.getElementById("path").textContent = path;
    document.getElementById("address").textContent = address;
    document.getElementById("extendedPrivateKey").value = xprv;
    document.getElementById("regularPrivateKey").value = wif;
    renderQr(address);
  }

  function applyMnemonicFromUi() {
    updateAddressFromCurrentMnemonic({ normalizeTextarea: true });
  }

  function updatePrivateKeyVisibility() {
    var showExtended = document.getElementById("showPrivateKey").checked;
    var showRegular = document.getElementById("showRegularPrivateKey").checked;
    document.getElementById("privateKeyBlock").style.display = showExtended ? "block" : "none";
    document.getElementById("regularPrivateKeyBlock").style.display = showRegular ? "block" : "none";
  }

  function regenerate() {
    var wordCount = parseInt(document.getElementById("wordCount").value, 10);
    var fullEntropy = getInitialEntropyBytes();
    var neededLen = wordCount === 12 ? 16 : 32;
    var selectedEntropy = takeCenterBytes(fullEntropy, neededLen);
    appState.mnemonic = mnemonicEngine.toMnemonic(selectedEntropy);
    document.getElementById("mnemonic").value = appState.mnemonic;
    updateAddressFromCurrentMnemonic();
  }

  function showSeedProgress() {
    // Display live entropy bytes while user is seeding.
    var pool = SecureRandom.pool;
    document.getElementById("seedpooldisplay").textContent = bytesToHex(pool);
    var percent = Math.round((seeder.seedCount / seeder.seedLimit) * 100);
    if (percent > 100) percent = 100;
    document.getElementById("mousemovelimit").textContent = percent + "%";
  }

  function seedingOver() {
    seeder.active = false;
    document.getElementById("generate").style.display = "none";
    regenerate();
  }

  function seedFromMouse(evt) {
    if (!seeder.active) return;
    var now = new Date().getTime();
    if (seeder.seedCount >= seeder.seedLimit) {
      seedingOver();
      return;
    }
    if ((now - seeder.lastInputTime) > 40) {
      SecureRandom.seedTime();
      SecureRandom.seedInt16(evt.clientX * evt.clientY);
      seeder.seedCount += 1;
      seeder.lastInputTime = now;
      showSeedProgress();
      if (seeder.seedCount >= seeder.seedLimit) {
        seedingOver();
      }
    }
  }

  function seedFromKey(evt) {
    if (!seeder.active) return;
    if (seeder.seedCount >= seeder.seedLimit) {
      seedingOver();
      return;
    }
    if (!evt || !evt.which) return;
    var now = new Date().getTime();
    var keyPressTimeDiff = now - seeder.lastInputTime;
    SecureRandom.seedTime();
    SecureRandom.seedInt8(evt.which);
    SecureRandom.seedInt8(keyPressTimeDiff);
    seeder.seedCount += 1;
    seeder.lastInputTime = now;
    showSeedProgress();
    if (seeder.seedCount >= seeder.seedLimit) {
      seedingOver();
    }
  }

  function init() {
    var randomByte = Crypto.util.randomBytes(12)[11];
    seeder.seedLimit = 200 + Math.floor(randomByte);
    seeder.seedCount = 0;
    seeder.active = true;
    seeder.lastInputTime = new Date().getTime();

    document.getElementById("generatekeyinput").value = "";
    document.getElementById("mousemovelimit").textContent = "0%";
    document.getElementById("generate").style.display = "flex";
    showSeedProgress();
  }

  function resetSeedingCycle() {
    var randomByte = Crypto.util.randomBytes(12)[11];
    seeder.seedLimit = 200 + Math.floor(randomByte);
    seeder.seedCount = 0;
    seeder.active = true;
    seeder.lastInputTime = new Date().getTime();

    document.getElementById("generatekeyinput").value = "";
    document.getElementById("mousemovelimit").textContent = "0%";
    document.getElementById("generate").style.display = "flex";
    showSeedProgress();
  }

  function wireEvents() {
    document.body.addEventListener("click", function () {
      SecureRandom.seedTime();
    });
    document.body.addEventListener("mousemove", seedFromMouse);
    document.getElementById("generatekeyinput").addEventListener("keydown", seedFromKey);

    document.getElementById("regenerate").addEventListener("click", resetSeedingCycle);
    document.getElementById("wordCount").addEventListener("change", regenerate);
    document.getElementById("network").addEventListener("change", function () {
      updateAddressFromCurrentMnemonic();
    });
    document.getElementById("passphrase").addEventListener("input", function () {
      updateAddressFromCurrentMnemonic();
    });
    document.getElementById("applyMnemonic").addEventListener("click", applyMnemonicFromUi);
    document.getElementById("showPrivateKey").addEventListener("change", updatePrivateKeyVisibility);
    document.getElementById("showRegularPrivateKey").addEventListener("change", updatePrivateKeyVisibility);
  }

  window.addEventListener("load", function () {
    wireEvents();
    init();
  });
})();
