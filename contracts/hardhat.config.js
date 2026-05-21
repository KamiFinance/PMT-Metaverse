require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

const PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY || "0x0000000000000000000000000000000000000000000000000000000000000001";

module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      evmVersion: "cancun",
    },
  },
  networks: {
    pmtchain: {
      url: "https://node1-ipm.dweb3.wtf",
      chainId: 290290,
      accounts: [PRIVATE_KEY],
      gasPrice: "auto",
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
    },
  },
  etherscan: {
    apiKey: {
      pmtchain: process.env.EXPLORER_API_KEY || "any",
    },
    customChains: [
      {
        network: "pmtchain",
        chainId: 290290,
        urls: {
          apiURL:     process.env.EXPLORER_API_URL || "https://scan.dweb3.wtf/api",
          browserURL: process.env.EXPLORER_URL     || "https://scan.dweb3.wtf",
        },
      },
    ],
  },
};
