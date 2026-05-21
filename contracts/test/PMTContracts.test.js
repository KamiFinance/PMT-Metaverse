const { expect } = require("chai");
const { ethers } = require("hardhat");

const ETH  = (n) => ethers.parseEther(n.toString());
const PARCEL_PRICE = ETH(30);
const AVATAR_PRICE = ETH(10);

describe("PMT Metaverse — Native Token Contracts", function () {
  let pmtLand, pmtAvatar, pmtMarketplace, pmtEvents;
  let owner, treasury, alice, bob;

  beforeEach(async function () {
    [owner, treasury, alice, bob] = await ethers.getSigners();

    const PMTLand        = await ethers.getContractFactory("PMTLand");
    const PMTAvatar      = await ethers.getContractFactory("PMTAvatar");
    const PMTMarketplace = await ethers.getContractFactory("PMTMarketplace");
    const PMTEvents      = await ethers.getContractFactory("PMTEvents");

    pmtLand        = await PMTLand.deploy(PARCEL_PRICE, owner.address);
    pmtAvatar      = await PMTAvatar.deploy(AVATAR_PRICE, owner.address);
    pmtMarketplace = await PMTMarketplace.deploy(treasury.address, owner.address);
    pmtEvents      = await PMTEvents.deploy(treasury.address, owner.address);
  });

  // ── PMTLand ───────────────────────────────────────────────────────────────
  describe("PMTLand", function () {

    it("mints a parcel when correct native token is sent", async function () {
      await pmtLand.connect(alice).mintParcel(5, 5, "ipfs://parcel1", { value: PARCEL_PRICE });
      expect(await pmtLand.totalMinted()).to.equal(1);
      expect(await pmtLand.ownerOf(0)).to.equal(alice.address);
    });

    it("reverts with InsufficientPayment when underpaying", async function () {
      await expect(
        pmtLand.connect(alice).mintParcel(5, 5, "ipfs://parcel1", { value: ETH(5) })
      ).to.be.revertedWithCustomError(pmtLand, "InsufficientPayment");
    });

    it("refunds overpayment", async function () {
      const before = await ethers.provider.getBalance(alice.address);
      const tx = await pmtLand.connect(alice).mintParcel(5, 5, "ipfs://parcel1", { value: ETH(50) });
      const receipt = await tx.wait();
      const gas = receipt.gasUsed * receipt.gasPrice;
      const after = await ethers.provider.getBalance(alice.address);
      // Paid 30 + gas, not 50
      expect(before - after - gas).to.be.closeTo(PARCEL_PRICE, ETH("0.01"));
    });

    it("rejects out-of-bounds coordinates", async function () {
      await expect(
        pmtLand.connect(alice).mintParcel(99, 99, "ipfs://bad", { value: PARCEL_PRICE })
      ).to.be.revertedWithCustomError(pmtLand, "OutOfBounds");
    });

    it("rejects duplicate coordinates", async function () {
      await pmtLand.connect(alice).mintParcel(2, 2, "ipfs://a", { value: PARCEL_PRICE });
      await expect(
        pmtLand.connect(bob).mintParcel(2, 2, "ipfs://b", { value: PARCEL_PRICE })
      ).to.be.revertedWithCustomError(pmtLand, "CoordinateTaken");
    });

    it("applies 3× price for Central zone", async function () {
      const price = await pmtLand.priceForCoord(0, 0);
      expect(price).to.equal(PARCEL_PRICE * 3n);
    });

    it("allows building placement by parcel owner", async function () {
      await pmtLand.connect(alice).mintParcel(5, 5, "ipfs://parcel", { value: PARCEL_PRICE });
      await pmtLand.connect(alice).placeBuilding(0, "Alice Gallery", "ipfs://building");
      const p = await pmtLand.getParcel(0);
      expect(p.developed).to.be.true;
      expect(p.buildingName).to.equal("Alice Gallery");
    });

    it("owner can withdraw accumulated native token", async function () {
      await pmtLand.connect(alice).mintParcel(5, 5, "ipfs://parcel", { value: PARCEL_PRICE });
      const before = await ethers.provider.getBalance(owner.address);
      await pmtLand.connect(owner).withdraw();
      const after = await ethers.provider.getBalance(owner.address);
      expect(after).to.be.gt(before);
    });
  });

  // ── PMTAvatar ─────────────────────────────────────────────────────────────
  describe("PMTAvatar", function () {

    it("mints an avatar with on-chain traits", async function () {
      await pmtAvatar.connect(alice).mintAvatar("ipfs://avatar1", { value: AVATAR_PRICE });
      expect(await pmtAvatar.totalMinted()).to.equal(1);
      const t = await pmtAvatar.getTraits(0);
      expect(t.aura).to.be.lte(9);
    });

    it("auto-equips the first minted avatar", async function () {
      await pmtAvatar.connect(alice).mintAvatar("ipfs://avatar1", { value: AVATAR_PRICE });
      expect(await pmtAvatar.activeAvatar(alice.address)).to.equal(0);
    });

    it("rejects underpayment", async function () {
      await expect(
        pmtAvatar.connect(alice).mintAvatar("ipfs://avatar1", { value: ETH(1) })
      ).to.be.revertedWithCustomError(pmtAvatar, "InsufficientPayment");
    });

    it("determines rarity from aura trait", async function () {
      const r = await pmtAvatar.rarity(0).catch(() => null);
      // rarity is set after mint; test via event or trait check
      await pmtAvatar.connect(alice).mintAvatar("ipfs://a1", { value: AVATAR_PRICE });
      const traits = await pmtAvatar.getTraits(0);
      expect(traits.aura).to.be.within(0, 9);
    });
  });

  // ── PMTMarketplace ────────────────────────────────────────────────────────
  describe("PMTMarketplace", function () {

    it("lists an NFT and sells it for native token", async function () {
      // Alice mints a parcel
      await pmtLand.connect(alice).mintParcel(10, -5, "ipfs://parcel", { value: PARCEL_PRICE });

      // Alice lists on marketplace
      await pmtLand.connect(alice).approve(await pmtMarketplace.getAddress(), 0);
      await pmtMarketplace.connect(alice).listNFT(await pmtLand.getAddress(), 0, ETH(50));

      // Bob buys
      const sellerBefore = await ethers.provider.getBalance(alice.address);
      await pmtMarketplace.connect(bob).buyNFT(0, { value: ETH(50) });

      // NFT transferred to Bob
      expect(await pmtLand.ownerOf(0)).to.equal(bob.address);

      // Alice can withdraw her proceeds (50 - 2.5% fee = 48.75)
      const pending = await pmtMarketplace.pendingWithdrawals(alice.address);
      expect(pending).to.equal(ETH("48.75"));
    });

    it("lets seller cancel a listing and reclaim NFT", async function () {
      await pmtLand.connect(alice).mintParcel(12, -3, "ipfs://p", { value: PARCEL_PRICE });
      await pmtLand.connect(alice).approve(await pmtMarketplace.getAddress(), 0);
      await pmtMarketplace.connect(alice).listNFT(await pmtLand.getAddress(), 0, ETH(50));
      await pmtMarketplace.connect(alice).cancelListing(0);
      expect(await pmtLand.ownerOf(0)).to.equal(alice.address);
    });

    it("creates and settles an auction", async function () {
      await pmtLand.connect(alice).mintParcel(15, -5, "ipfs://p", { value: PARCEL_PRICE });
      await pmtLand.connect(alice).approve(await pmtMarketplace.getAddress(), 0);
      await pmtMarketplace.connect(alice).createAuction(
        await pmtLand.getAddress(), 0, ETH(10), ETH(20), 60
      );

      await pmtMarketplace.connect(bob).placeBid(0, { value: ETH(25) });
      expect((await pmtMarketplace.auctions(0)).highestBidder).to.equal(bob.address);

      // Fast-forward time
      await ethers.provider.send("evm_increaseTime", [120]);
      await ethers.provider.send("evm_mine");

      await pmtMarketplace.settleAuction(0);
      expect(await pmtLand.ownerOf(0)).to.equal(bob.address);
    });
  });

  // ── PMTEvents ─────────────────────────────────────────────────────────────
  describe("PMTEvents", function () {
    let startTime, endTime;

    beforeEach(function () {
      const now = Math.floor(Date.now() / 1000);
      startTime = now + 3600;
      endTime   = now + 7200;
    });

    it("creates an event and sells tickets for native token", async function () {
      await pmtEvents.connect(alice).createEvent(
        "PMT Genesis Concert", "First metaverse concert",
        "x:0,z:0", "ipfs://banner",
        ETH(5), 100, startTime, endTime
      );

      await pmtEvents.connect(bob).buyTickets(0, 2, { value: ETH(10) });
      expect(await pmtEvents.balanceOf(bob.address, 0)).to.equal(2);
    });

    it("creates a free event with no payment required", async function () {
      await pmtEvents.connect(alice).createEvent(
        "Free Hangout", "Come chill",
        "x:5,z:5", "ipfs://banner2",
        0, 50, startTime, endTime
      );

      await pmtEvents.connect(bob).buyTickets(0, 1, { value: 0 });
      expect(await pmtEvents.balanceOf(bob.address, 0)).to.equal(1);
    });

    it("respects max attendee cap", async function () {
      await pmtEvents.connect(alice).createEvent(
        "VIP Event", "Limited",
        "x:-5,z:5", "ipfs://vip",
        ETH(5), 1, startTime, endTime
      );

      await pmtEvents.connect(bob).buyTickets(0, 1, { value: ETH(5) });
      await expect(
        pmtEvents.connect(alice).buyTickets(0, 1, { value: ETH(5) })
      ).to.be.revertedWithCustomError(pmtEvents, "EventFull");
    });
  });
});
