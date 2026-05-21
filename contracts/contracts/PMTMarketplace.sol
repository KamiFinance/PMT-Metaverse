// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title PMTMarketplace
 * @notice Buy, sell and auction any ERC-721 NFT using the chain's native token.
 *
 *         Fixed-price listings: seller sets price, buyer sends exact native token.
 *         English auctions:     5% minimum bid increment, reserve price support.
 *         Platform fee:         2.5% on all sales (adjustable up to 10%).
 *         Payouts use pull-withdrawal for safety.
 */
contract PMTMarketplace is Ownable, ReentrancyGuard {

    uint256 public platformFeeBps = 250;   // 2.5%
    address public feeRecipient;
    uint256 private _nextListingId;
    uint256 private _nextAuctionId;

    // ── Structs ───────────────────────────────────────────────────────────────

    struct Listing {
        address seller;
        address nftContract;
        uint256 tokenId;
        uint256 price;       // native token, wei
        bool    active;
        uint256 listedAt;
    }

    struct Auction {
        address seller;
        address nftContract;
        uint256 tokenId;
        uint256 startPrice;
        uint256 reservePrice;
        uint256 highestBid;
        address highestBidder;
        uint256 endTime;
        bool    settled;
    }

    mapping(uint256 => Listing) public listings;
    mapping(uint256 => Auction) public auctions;

    // Pull-withdrawal: outbid refunds + seller proceeds accumulate here
    mapping(address => uint256) public pendingWithdrawals;

    // ── Events ────────────────────────────────────────────────────────────────

    event NFTListed(uint256 indexed listingId, address indexed seller, address nftContract, uint256 tokenId, uint256 price);
    event NFTSold(uint256 indexed listingId, address indexed buyer, address indexed seller, uint256 price);
    event ListingCancelled(uint256 indexed listingId);
    event AuctionCreated(uint256 indexed auctionId, address seller, address nftContract, uint256 tokenId, uint256 endTime);
    event BidPlaced(uint256 indexed auctionId, address indexed bidder, uint256 amount);
    event AuctionSettled(uint256 indexed auctionId, address winner, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    event FeeUpdated(uint256 newFeeBps);

    // ── Errors ────────────────────────────────────────────────────────────────

    error NotActive();
    error NotSeller();
    error WrongPayment(uint256 sent, uint256 required);
    error AuctionLive();
    error AuctionOver();
    error AuctionNotOver();
    error BidTooLow(uint256 minBid);
    error AlreadySettled();
    error FeeTooHigh();
    error ZeroPrice();
    error TransferFailed();
    error NothingToWithdraw();

    constructor(address _feeRecipient, address _owner) Ownable(_owner) {
        feeRecipient = _feeRecipient;
    }

    // ── Fixed-price Listings ─────────────────────────────────────────────────

    /**
     * @notice List an NFT at a fixed price in native token.
     *         Caller must approve this contract on the NFT contract first.
     */
    function listNFT(address nftContract, uint256 tokenId, uint256 price)
        external returns (uint256 listingId)
    {
        if (price == 0) revert ZeroPrice();
        IERC721(nftContract).transferFrom(msg.sender, address(this), tokenId);

        listingId = _nextListingId++;
        listings[listingId] = Listing({
            seller:      msg.sender,
            nftContract: nftContract,
            tokenId:     tokenId,
            price:       price,
            active:      true,
            listedAt:    block.timestamp
        });

        emit NFTListed(listingId, msg.sender, nftContract, tokenId, price);
    }

    /**
     * @notice Buy a listed NFT. Send exactly `listing.price` in native token.
     */
    function buyNFT(uint256 listingId) external payable nonReentrant {
        Listing storage l = listings[listingId];
        if (!l.active)          revert NotActive();
        if (msg.value < l.price) revert WrongPayment(msg.value, l.price);

        l.active = false;

        uint256 fee    = (l.price * platformFeeBps) / 10_000;
        uint256 payout = l.price - fee;

        // Fee to platform (pull)
        pendingWithdrawals[feeRecipient] += fee;
        // Proceeds to seller (pull)
        pendingWithdrawals[l.seller]     += payout;

        IERC721(l.nftContract).transferFrom(address(this), msg.sender, l.tokenId);

        // Refund any overpayment
        if (msg.value > l.price) {
            (bool ok,) = payable(msg.sender).call{value: msg.value - l.price}("");
            if (!ok) revert TransferFailed();
        }

        emit NFTSold(listingId, msg.sender, l.seller, l.price);
    }

    /** @notice Cancel your own listing and reclaim the NFT. */
    function cancelListing(uint256 listingId) external {
        Listing storage l = listings[listingId];
        if (!l.active)            revert NotActive();
        if (l.seller != msg.sender) revert NotSeller();
        l.active = false;
        IERC721(l.nftContract).transferFrom(address(this), msg.sender, l.tokenId);
        emit ListingCancelled(listingId);
    }

    // ── Auctions ─────────────────────────────────────────────────────────────

    /**
     * @notice Create an English auction.
     * @param duration  Seconds the auction runs (e.g. 86400 = 24 h)
     */
    function createAuction(
        address nftContract,
        uint256 tokenId,
        uint256 startPrice,
        uint256 reservePrice,
        uint256 duration
    ) external returns (uint256 auctionId) {
        IERC721(nftContract).transferFrom(msg.sender, address(this), tokenId);

        auctionId = _nextAuctionId++;
        auctions[auctionId] = Auction({
            seller:        msg.sender,
            nftContract:   nftContract,
            tokenId:       tokenId,
            startPrice:    startPrice,
            reservePrice:  reservePrice,
            highestBid:    0,
            highestBidder: address(0),
            endTime:       block.timestamp + duration,
            settled:       false
        });

        emit AuctionCreated(auctionId, msg.sender, nftContract, tokenId, block.timestamp + duration);
    }

    /** @notice Place a bid. Send your bid amount in native token. */
    function placeBid(uint256 auctionId) external payable nonReentrant {
        Auction storage a = auctions[auctionId];
        if (block.timestamp >= a.endTime) revert AuctionOver();

        uint256 minBid = a.highestBid == 0
            ? a.startPrice
            : (a.highestBid * 105) / 100;  // 5% minimum increment

        if (msg.value < minBid) revert BidTooLow(minBid);

        // Queue refund for previous bidder
        if (a.highestBidder != address(0)) {
            pendingWithdrawals[a.highestBidder] += a.highestBid;
        }

        a.highestBid    = msg.value;
        a.highestBidder = msg.sender;

        emit BidPlaced(auctionId, msg.sender, msg.value);
    }

    /** @notice Settle auction after end time. Anyone can call this. */
    function settleAuction(uint256 auctionId) external nonReentrant {
        Auction storage a = auctions[auctionId];
        if (block.timestamp < a.endTime) revert AuctionNotOver();
        if (a.settled)                   revert AlreadySettled();
        a.settled = true;

        if (a.highestBid >= a.reservePrice && a.highestBidder != address(0)) {
            uint256 fee    = (a.highestBid * platformFeeBps) / 10_000;
            uint256 payout = a.highestBid - fee;
            pendingWithdrawals[feeRecipient] += fee;
            pendingWithdrawals[a.seller]     += payout;
            IERC721(a.nftContract).transferFrom(address(this), a.highestBidder, a.tokenId);
            emit AuctionSettled(auctionId, a.highestBidder, a.highestBid);
        } else {
            // Reserve not met — return NFT to seller, refund top bidder
            IERC721(a.nftContract).transferFrom(address(this), a.seller, a.tokenId);
            if (a.highestBidder != address(0)) {
                pendingWithdrawals[a.highestBidder] += a.highestBid;
            }
        }
    }

    /**
     * @notice Withdraw your accumulated native token (sale proceeds / refunds).
     */
    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        pendingWithdrawals[msg.sender] = 0;
        (bool ok,) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit Withdrawn(msg.sender, amount);
    }

    // ── Admin ─────────────────────────────────────────────────────────────────

    function setFee(uint256 newFeeBps) external onlyOwner {
        if (newFeeBps > 1000) revert FeeTooHigh();
        platformFeeBps = newFeeBps;
        emit FeeUpdated(newFeeBps);
    }

    function setFeeRecipient(address newRecipient) external onlyOwner {
        feeRecipient = newRecipient;
    }
}
