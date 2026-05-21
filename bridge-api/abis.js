export const LAND_ABI = [
  "function parcelPrice() view returns (uint256)",
  "function totalMinted() view returns (uint256)",
  "function getParcel(uint256) view returns (tuple(int16 x,int16 z,uint8 zone,bool developed,string buildingURI,string buildingName,uint256 mintedAt))",
  "function ownerOf(uint256) view returns (address)",
  "function isCoordTaken(int16,int16) view returns (bool)",
  "function priceForCoord(int16,int16) view returns (uint256)",
  "function mintParcel(int16,int16,string) payable",
  "function placeBuilding(uint256,string,string)",
  "event ParcelMinted(address indexed owner,uint256 indexed tokenId,int16 x,int16 z,uint8 zone,uint256 pricePaid)",
];

export const AVATAR_ABI = [
  "function mintPrice() view returns (uint256)",
  "function totalMinted() view returns (uint256)",
  "function getTraits(uint256) view returns (tuple(uint8 body,uint8 skin,uint8 hair,uint8 outfit,uint8 accessory,uint8 aura,uint8 expression,uint8 background))",
  "function rarity(uint256) view returns (uint8)",
  "function activeAvatar(address) view returns (uint256)",
  "function getOwnedAvatars(address) view returns (uint256[])",
  "function mintAvatar(string) payable returns (uint256)",
  "function equipAvatar(uint256)",
  "event AvatarMinted(address indexed,uint256 indexed,uint8,tuple(uint8,uint8,uint8,uint8,uint8,uint8,uint8,uint8))",
];

export const MARKETPLACE_ABI = [
  "function listings(uint256) view returns (address seller,address nftContract,uint256 tokenId,uint256 price,bool active,uint256 listedAt)",
  "function buyNFT(uint256) payable",
  "function listNFT(address,uint256,uint256) returns (uint256)",
  "event NFTListed(uint256 indexed,address indexed,address,uint256,uint256)",
  "event NFTSold(uint256 indexed,address indexed,address indexed,uint256)",
];
