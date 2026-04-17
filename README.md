# Zorkcoin Paper Wallet

A browser-based Zorkcoin paper wallet generator focused on:

- BIP39 mnemonic creation (12 or 24 words)
- optional BIP39 passphrase support
- Zorkcoin Bech32 address derivation
- QR code generation for easy transfer
- optional display of extended private key and regular WIF private key

Hosted version: [https://keygen.zork.network](https://keygen.zork.network)

## Security model

This project is intended to be run client-side in your browser.  
You can download the generated `paper.html` and run it locally, including fully offline (air-gapped), for higher operational security.

## Build and run

From the `paper` directory:

```bash
npm install
npx grunt
```

This builds:

- `paper.html`

Open `paper.html` in a browser.  
For offline use, copy `paper.html` to an offline machine and open it there.

## User flow

1. Entropy collection screen appears on load (mouse movement + keypress entropy).
2. Select:
   - mnemonic length (12 or 24)
   - network (main/test/regtest)
3. Review generated:
   - mnemonic
   - BIP84 path
   - Bech32 address
   - QR code
4. Optionally provide a BIP39 passphrase (address updates live).
5. Optionally reveal:
   - extended private key
   - regular private key (WIF)

## Legacy wallet import (WIF)

If your Zorkcoin node build does not support descriptor wallets, import the regular private key (WIF) for the generated address.

### Import with `importprivkey`

```bash
zorkcoin-cli -rpcwallet=<wallet_name> importprivkey "<wif>" "paper" true
```

- `<wif>`: private key in Wallet Import Format
- `"paper"`: optional label
- `true`: rescan chain for historical transactions

If you want to skip immediate rescan:

```bash
zorkcoin-cli -rpcwallet=<wallet_name> importprivkey "<wif>" "paper" false
```

### Verify import

```bash
zorkcoin-cli -rpcwallet=<wallet_name> getaddressinfo "<address>"
zorkcoin-cli -rpcwallet=<wallet_name> listunspent
zorkcoin-cli -rpcwallet=<wallet_name> getbalances
```

