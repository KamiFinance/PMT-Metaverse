// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title PMTLand
 * @notice Land parcel registry for the PMT Metaverse.
 *         Payments in the chain's native token.
 *
 *         Grid: 64 × 32 = 2,048 parcels
 *         X range: -32 → +31
 *         Z range: -16 → +15
 *
 *         Zones (auto-assigned by coordinates):
 *           Central    x[-2,2]  z[-2,2]   → 3× price (premium)
 *           Gallery    x > 8,   z < 0
 *           Arena      x < -8,  z < 0
 *           Market     z < -8
 *           AvatarLab  x < 0,   z > 5
 *           Wilderness everything else
 */
contract PMTLand is ERC721URIStorage, Ownable, ReentrancyGuard {

    uint256 public constant TOTAL_PARCELS  = 2048;
    uint256 public parcelPrice;            // native token, wei
    uint256 public premiumMultiplier = 3;  // Central zone costs 3×

    uint256 private _nextTokenId;

    enum Zone { Wilderness, Gallery, Arena, Market, AvatarLab, Central }

    struct Parcel {
        int16   x;
        int16   z;
        Zone    zone;
        bool    developed;
        string  buildingURI;    // IPFS URI of 3D build metadata
        string  buildingName;
        uint256 mintedAt;
    }

    mapping(uint256 => Parcel)  public parcels;
    mapping(bytes32 => bool)    private _coordTaken;

    event ParcelMinted(address indexed owner, uint256 indexed tokenId, int16 x, int16 z, Zone zone, uint256 pricePaid);
    event BuildingPlaced(uint256 indexed tokenId, string buildingName, string uri);
    event BuildingRemoved(uint256 indexed tokenId);
    event PriceUpdated(uint256 newPrice);
    event Withdrawal(address indexed to, uint256 amount);

    error AllParcelsMinted();
    error CoordinateTaken(int16 x, int16 z);
    error OutOfBounds(int16 x, int16 z);
    error InsufficientPayment(uint256 sent, uint256 required);
    error NotOwner(uint256 tokenId);
    error TransferFailed();

    constructor(uint256 _parcelPrice, address _owner)
        ERC721("PMT Land", "PMTL")
        Ownable(_owner)
    {
        parcelPrice = _parcelPrice;
    }

    /**
     * @notice Mint a land parcel. Send the required native token with this call.
     * @param x    World X coordinate  [-32, 31]
     * @param z    World Z coordinate  [-16, 15]
     * @param uri  IPFS URI for parcel metadata
     */
    function mintParcel(int16 x, int16 z, string calldata uri)
        external payable nonReentrant
    {
        if (_nextTokenId >= TOTAL_PARCELS)       revert AllParcelsMinted();
        if (x < -32 || x > 31 || z < -16 || z > 15) revert OutOfBounds(x, z);

        bytes32 key = keccak256(abi.encodePacked(x, z));
        if (_coordTaken[key]) revert CoordinateTaken(x, z);

        Zone    zone  = _zone(x, z);
        uint256 price = zone == Zone.Central
            ? parcelPrice * premiumMultiplier
            : parcelPrice;

        if (msg.value < price) revert InsufficientPayment(msg.value, price);

        _coordTaken[key] = true;
        uint256 id = _nextTokenId++;

        parcels[id] = Parcel({
            x: x, z: z, zone: zone,
            developed:    false,
            buildingURI:  "",
            buildingName: "",
            mintedAt:     block.timestamp
        });

        _safeMint(msg.sender, id);
        _setTokenURI(id, uri);

        // Refund overpayment
        if (msg.value > price) {
            (bool ok,) = payable(msg.sender).call{value: msg.value - price}("");
            if (!ok) revert TransferFailed();
        }

        emit ParcelMinted(msg.sender, id, x, z, zone, price);
    }

    /** @notice Place or update a 3D building on your parcel. */
    function placeBuilding(uint256 tokenId, string calldata name, string calldata uri)
        external
    {
        if (ownerOf(tokenId) != msg.sender) revert NotOwner(tokenId);
        parcels[tokenId].developed    = true;
        parcels[tokenId].buildingURI  = uri;
        parcels[tokenId].buildingName = name;
        emit BuildingPlaced(tokenId, name, uri);
    }

    /** @notice Remove building from parcel (keeps ownership). */
    function removeBuilding(uint256 tokenId) external {
        if (ownerOf(tokenId) != msg.sender) revert NotOwner(tokenId);
        parcels[tokenId].developed    = false;
        parcels[tokenId].buildingURI  = "";
        parcels[tokenId].buildingName = "";
        emit BuildingRemoved(tokenId);
    }

    // ── View ──────────────────────────────────────────────────────────────────

    function getParcel(uint256 tokenId) external view returns (Parcel memory) {
        return parcels[tokenId];
    }

    function totalMinted() external view returns (uint256) { return _nextTokenId; }

    function isCoordTaken(int16 x, int16 z) external view returns (bool) {
        return _coordTaken[keccak256(abi.encodePacked(x, z))];
    }

    function priceForCoord(int16 x, int16 z) external view returns (uint256) {
        return _zone(x, z) == Zone.Central
            ? parcelPrice * premiumMultiplier
            : parcelPrice;
    }

    // ── Admin ─────────────────────────────────────────────────────────────────

    function setParcelPrice(uint256 newPrice) external onlyOwner {
        parcelPrice = newPrice;
        emit PriceUpdated(newPrice);
    }

    /** @notice Withdraw accumulated native token to owner. */
    function withdraw() external onlyOwner {
        uint256 bal = address(this).balance;
        (bool ok,) = payable(owner()).call{value: bal}("");
        if (!ok) revert TransferFailed();
        emit Withdrawal(owner(), bal);
    }

    // ── Internal ──────────────────────────────────────────────────────────────

    function _zone(int16 x, int16 z) internal pure returns (Zone) {
        if (x >= -2 && x <= 2 && z >= -2 && z <= 2) return Zone.Central;
        if (x > 8  && z < 0)  return Zone.Gallery;
        if (x < -8 && z < 0)  return Zone.Arena;
        if (z < -8)            return Zone.Market;
        if (x < 0  && z > 5)  return Zone.AvatarLab;
        return Zone.Wilderness;
    }
}
