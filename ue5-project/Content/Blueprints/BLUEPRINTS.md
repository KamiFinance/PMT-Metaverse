# PMT Metaverse — UE5 Blueprint Reference

## Required Blueprints (create in UE5 editor)

### BP_PMTGameMode
- Parent: GameModeBase
- On BeginPlay:
  1. Call BP_BridgeAPI → GET /world/parcels → spawn parcel actors
  2. Call BP_BridgeAPI → GET /world/chain → set HUD block number
  3. Spawn BP_MetaverseWorld (manages all districts)
- On Pixel Streaming UI Interaction received:
  - `wallet_connected` → store wallet address, highlight owned parcels
  - Any `ue5_zone_change` → update HUD zone label

### BP_BridgeAPI
- Variables: BridgeURL (string, default `http://localhost:4000`), APIKey (string)
- Functions (all async using HTTP Request node):

  **GetParcels()** → HTTP GET /world/parcels
  - On Complete: parse JSON array, call SpawnParcelActor for each

  **GetAvatarForWallet(address)** → HTTP GET /world/avatars/{address}
  - On Complete: parse traits, spawn/update BP_MetaHumanAvatar

  **RequestMintParcel(x, z)** → HTTP POST /transactions/mint-parcel
  - On Complete: emit UI interaction `ue5_request_tx` with payload
  - Browser overlay handles MetaMask signing

  **RequestMintAvatar()** → HTTP POST /transactions/mint-avatar
  - Same pattern

### BP_ParcelActor
- Represents one 10×10m land parcel in the world
- Variables: TokenID, CoordX, CoordZ, ZoneID, OwnerAddress, bDeveloped, BuildingName
- Components:
  - StaticMeshComponent (plane, 10×10m, zone-specific material)
  - NiagaraComponent (zone glow particle system)
  - BoxCollision (for click detection)
- Materials per zone:
  - M_Parcel_Gallery   (teal emissive, glass-like surface)
  - M_Parcel_Arena     (red-orange emissive, concrete)
  - M_Parcel_Market    (amber emissive, metallic)
  - M_Parcel_AvatarLab (purple emissive, neon)
  - M_Parcel_Central   (indigo emissive, premium)
  - M_Parcel_Wild      (dark blue emissive, basic)
  - M_Parcel_Owned     (bright green emissive, your parcel)
- On Clicked:
  1. Show Info Widget (tokenId, zone, owner)
  2. If wallet connected + parcel available: emit RequestMintParcel UI interaction

### BP_MetaHumanAvatar
- Parent: Character
- Uses MetaHuman plugin — import from Quixel Bridge
- Variables: AvatarID, Traits (struct), Rarity (enum)
- Functions:
  - ApplyTraits(traits): set morph targets, material parameters from on-chain data
  - SetAura(rarity): attach Niagara aura VFX
    - Common:    none
    - Rare:      NS_AuraBlue (blue particle system)
    - Epic:      NS_AuraPurple (purple glow)
    - Legendary: NS_AuraGold (golden particles + glow)
- Aura material intensity driven by Aura trait value (0-9)
- Outfit color set from material parameter `OutfitColor` (from trait index)
- Skin tone set from `SkinColor` morph/material param

### BP_MetaverseWorld (Level Blueprint helper)
- Manages procedural city generation using PCG (Procedural Content Generation)
- Zones defined as Box components positioned at world coordinates:
  - Gallery District:  X=1800, Z=-600, size=400×400×50
  - Arena District:    X=-1800, Z=-400
  - Token Exchange:    X=0, Z=-2100
  - Avatar Lab:        X=-1500, Z=1400
  - Marketplace:       X=0, Z=2100
  - Central Hub:       X=0, Z=0, size=200×200×50
- PCG Graph per zone generates Nanite buildings automatically
- Lumen sky light capture updates every 30 seconds

### WBP_HUD (UMG Widget)
- Shows on screen (with Pixel Streaming the browser overlay handles main HUD)
- Minimal UE5-side HUD for server-side rendering accuracy
- Elements: minimap, current zone name, FPS counter (dev only)

## Materials to Create

### M_Ground_Reflective
- Material Domain: Surface
- Shading Model: Default Lit
- Base Color: Vec3(0.01, 0.01, 0.06)
- Metallic: 0.92
- Roughness: 0.06
- Specular: 0.5
- Enable "Cast Ray Traced Shadows" for maximum realism

### M_Building_Glass
- Two-sided, Blend Mode: Translucent
- Base Color: Vec3(0.05, 0.05, 0.12)
- Metallic: 0.9, Roughness: 0.05
- Opacity: 0.4
- Emissive: driven by parameter `WindowColor` (set per building type)

### M_NeonSign (for building signs)
- Blend Mode: Additive
- Emissive: driven by `NeonColor` parameter × intensity
- Intensity animated with sine wave (pulsing glow)

## PCG Setup (for procedural city generation)

In Procedural Content Generation Graph for each zone:
1. Point Sampler on zone bounding box
2. Filter by distance to neighboring points (min 15m spacing)
3. Spawn random building mesh from curated Nanite mesh list
4. Randomize height scale (0.5–3.0×)
5. Snap to ground
6. Apply zone material variant

Building mesh list (create or source from Fab.com / Quixel):
- SM_TowerA, SM_TowerB (glass skyscrapers)
- SM_CommercialBlock (wide low buildings)
- SM_ArcadeBlock (neon-lit retail)
- SM_IndustrialUnit (utility buildings)
- SM_GlassDome (for arena centre)
- SM_PyramidTower (for token exchange focal point)
