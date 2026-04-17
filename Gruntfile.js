module.exports = function (grunt) {
  grunt.initConfig({
    combine: {
      single: {
        input: "./src/paper-ui.html",
        output: "./paper.html",
        tokens: [
          { token: "//paper.css", file: "./src/paper.css" },
          { token: "//cryptojs.js", file: "./src/cryptojs.js" },
          { token: "//cryptojs.sha256.js", file: "./src/cryptojs.sha256.js" },
          { token: "//cryptojs.ripemd160.js", file: "./src/cryptojs.ripemd160.js" },
          { token: "//biginteger.js", file: "./src/biginteger.js" },
          { token: "//ellipticcurve.js", file: "./src/ellipticcurve.js" },
          { token: "//bitcoinjs-lib.js", file: "./src/bitcoinjs-lib.js" },
          { token: "//bitcoinjs-lib.util.js", file: "./src/bitcoinjs-lib.util.js" },
          { token: "//bitcoinjs-lib.base58.js", file: "./src/bitcoinjs-lib.base58.js" },
          { token: "//bitcoinjs-lib.address.js", file: "./src/bitcoinjs-lib.address.js" },
          { token: "//bitcoinjs-lib.ecdsa.js", file: "./src/bitcoinjs-lib.ecdsa.js" },
          { token: "//bitcoinjs-lib.eckey.js", file: "./src/bitcoinjs-lib.eckey.js" },
          { token: "//securerandom.js", file: "./src/securerandom.js" },
          { token: "//crypto-sjcl.js", file: "./src/crypto-sjcl.js" },
          { token: "//jquery-3.2.1.js", file: "./src/jquery-3.2.1.js" },
          { token: "//wordlist_english.js", file: "./src/wordlist/wordlist_english.js" },
          { token: "//jsbip39.js", file: "./src/jsbip39.js" },
          { token: "//qrcode.js", file: "./src/qrcode.js" },
          { token: "//paper-app.js", file: "./src/paper-app.js" }
        ]
      }
    },
    lineending: {
      dist: {
        options: { eol: "lf" },
        files: { "./paper.html": ["./paper.html"] }
      }
    }
  });

  grunt.registerMultiTask("combine", "Inline tokenized files", function () {
    var config = this.data;
    var content = grunt.file.read(config.input);
    config.tokens.forEach(function (tokenConfig) {
      var replacement = tokenConfig.file ? grunt.file.read(tokenConfig.file) : "";
      content = content.replace(tokenConfig.token, replacement);
    });
    grunt.file.write(config.output, content);
    grunt.log.writeln("Built " + config.output);
  });

  grunt.loadNpmTasks("grunt-lineending");
  grunt.registerTask("default", ["combine:single", "lineending"]);
};
