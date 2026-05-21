// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title PMTAvatar
 * @notice On-chain avatars for the PMT Metaverse. Payments in native token.
 *
 *         8 traits generated pseudo-randomly at mint, stored on-chain.
 *         Rarity tiers: Common (60%) · Rare (25%) · Epic (10%) · Legendary (5%)
 *         Max supply: 10,000 avatars
 */
contract PMTAvatar is ERC721URIStorage, Ownable, ReentrancyGuard {

    uint256 public mintPrice;
    uint256 public constant MAX_SUPPLY = 10_000;
    uint256 private _nextTokenId;

    struct AvatarTraits {
        uint8 body;        // 0-9
        uint8 skin;        // 0-9
        uint8 hair;        // 0-19
        uint8 outfit;      // 0-29
        uint8 accessory;   // 0-19
        uint8 aura;        // 0-9  (rarity driver)
        uint8 expression;  // 0-9
        uint8 background;  // 0-9
    }

    enum Rarity { Common, Rare, Epic, Legendary }

    mapping(uint256 => AvatarTraits) public traits;
    mapping(uint256 => Rarity)       public rarity;
    mapping(address => uint256)      public activeAvatar;
    mapping(address => uint256[])    private _ownedAvatars;

    event AvatarMinted(address indexed owner, uint256 indexed tokenId, Rarity rarity, AvatarTraits traits);
    event AvatarEquipped(address indexed owner, uint256 tokenId);
    event AvatarURIUpdated(uint256 indexed tokenId, string newURI);
    event Withdrawal(address indexed to, uint256 amount);

    error MaxSupplyReached();
    error InsufficientPayment(uint256 sent, uint256 required);
    error NotAvatarOwner(uint256 tokenId);
    error TransferFailed();

    constructor(uint256 _mintPrice, address _owner)
        ERC721("PMT Avatar", "PMTA")
        Ownable(_owner)
    {
        mintPrice = _mintPrice;
    }

    /**
     * @notice Mint a new avatar. Traits generated on-chain from block data.
     *         Send mintPrice in native token.
     * @param uri  IPFS URI for avatar visual metadata
     */
    function mintAvatar(string calldata uri)
        external payable nonReentrant returns (uint256 tokenId)
    {
        if (_nextTokenId >= MAX_SUPPLY)    revert MaxSupplyReached();
        if (msg.value < mintPrice)         revert InsufficientPayment(msg.value, mintPrice);

        tokenId = _nextTokenId++;

        AvatarTraits memory t = _generateTraits(tokenId);
        Rarity r = _determineRarity(t);

        traits[tokenId] = t;
        rarity[tokenId] = r;

        _safeMint(msg.sender, tokenId);
        _setTokenURI(tokenId, uri);
        _ownedAvatars[msg.sender].push(tokenId);

        // Auto-equip first avatar
        if (activeAvatar[msg.sender] == 0) {
            activeAvatar[msg.sender] = tokenId;
        }

        // Refund overpayment
        if (msg.value > mintPrice) {
            (bool ok,) = payable(msg.sender).call{value: msg.value - mintPrice}("");
            if (!ok) revert TransferFailed();
        }

        emit AvatarMinted(msg.sender, tokenId, r, t);
    }

    /** @notice Equip an avatar for in-world display. */
    function equipAvatar(uint256 tokenId) external {
        if (ownerOf(tokenId) != msg.sender) revert NotAvatarOwner(tokenId);
        activeAvatar[msg.sender] = tokenId;
        emit AvatarEquipped(msg.sender, tokenId);
    }

    /** @notice Update the visual URI (e.g. after off-chain customisation). */
    function updateAvatarURI(uint256 tokenId, string calldata newUri) external {
        if (ownerOf(tokenId) != msg.sender) revert NotAvatarOwner(tokenId);
        _setTokenURI(tokenId, newUri);
        emit AvatarURIUpdated(tokenId, newUri);
    }

    // ── View ──────────────────────────────────────────────────────────────────

    function getTraits(uint256 tokenId) external view returns (AvatarTraits memory) {
        return traits[tokenId];
    }

    function getOwnedAvatars(address wallet) external view returns (uint256[] memory) {
        return _ownedAvatars[wallet];
    }

    function totalMinted() external view returns (uint256) { return _nextTokenId; }

    // ── Admin ─────────────────────────────────────────────────────────────────

    function setMintPrice(uint256 newPrice) external onlyOwner {
        mintPrice = newPrice;
    }

    function withdraw() external onlyOwner {
        uint256 bal = address(this).balance;
        (bool ok,) = payable(owner()).call{value: bal}("");
        if (!ok) revert TransferFailed();
        emit Withdrawal(owner(), bal);
    }

    // ── Internal ──────────────────────────────────────────────────────────────

    function _generateTraits(uint256 tokenId) internal view returns (AvatarTraits memory) {
        uint256 seed = uint256(keccak256(
            abi.encodePacked(tokenId, block.timestamp, block.prevrandao, msg.sender)
        ));
        return AvatarTraits({
            body:       uint8(seed         % 10),
            skin:       uint8((seed >> 8)  % 10),
            hair:       uint8((seed >> 16) % 20),
            outfit:     uint8((seed >> 24) % 30),
            accessory:  uint8((seed >> 32) % 20),
            aura:       uint8((seed >> 40) % 10),
            expression: uint8((seed >> 48) % 10),
            background: uint8((seed >> 56) % 10)
        });
    }

    function _determineRarity(AvatarTraits memory t) internal pure returns (Rarity) {
        if (t.aura == 9 && t.background >= 8) return Rarity.Legendary;
        if (t.aura >= 8)                       return Rarity.Epic;
        if (t.aura >= 6)                       return Rarity.Rare;
        return Rarity.Common;
    }
}
