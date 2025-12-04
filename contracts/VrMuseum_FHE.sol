// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract VrMuseum_FHE is SepoliaConfig {
    struct EncryptedExhibit {
        uint256 id;
        euint32 encryptedTitle;   // Encrypted exhibit title
        euint32 encryptedArtist;  // Encrypted artist name
        euint32 encryptedEra;     // Encrypted historical era
        euint32 encryptedCategory; // Encrypted exhibit category
        uint256 timestamp;
    }
    
    struct DecryptedExhibit {
        string title;
        string artist;
        string era;
        string category;
        bool isRevealed;
    }

    uint256 public exhibitCount;
    mapping(uint256 => EncryptedExhibit) public encryptedExhibits;
    mapping(uint256 => DecryptedExhibit) public decryptedExhibits;
    
    mapping(string => euint32) private encryptedCategoryCount;
    string[] private categoryList;
    
    mapping(uint256 => uint256) private requestToExhibitId;
    
    event ExhibitSubmitted(uint256 indexed id, uint256 timestamp);
    event DecryptionRequested(uint256 indexed id);
    event ExhibitDecrypted(uint256 indexed id);
    
    modifier onlyCurator(uint256 exhibitId) {
        _;
    }
    
    function submitEncryptedExhibit(
        euint32 encryptedTitle,
        euint32 encryptedArtist,
        euint32 encryptedEra,
        euint32 encryptedCategory
    ) public {
        exhibitCount += 1;
        uint256 newId = exhibitCount;
        
        encryptedExhibits[newId] = EncryptedExhibit({
            id: newId,
            encryptedTitle: encryptedTitle,
            encryptedArtist: encryptedArtist,
            encryptedEra: encryptedEra,
            encryptedCategory: encryptedCategory,
            timestamp: block.timestamp
        });
        
        decryptedExhibits[newId] = DecryptedExhibit({
            title: "",
            artist: "",
            era: "",
            category: "",
            isRevealed: false
        });
        
        emit ExhibitSubmitted(newId, block.timestamp);
    }
    
    function requestExhibitDecryption(uint256 exhibitId) public onlyCurator(exhibitId) {
        EncryptedExhibit storage exhibit = encryptedExhibits[exhibitId];
        require(!decryptedExhibits[exhibitId].isRevealed, "Already decrypted");
        
        bytes32[] memory ciphertexts = new bytes32[](4);
        ciphertexts[0] = FHE.toBytes32(exhibit.encryptedTitle);
        ciphertexts[1] = FHE.toBytes32(exhibit.encryptedArtist);
        ciphertexts[2] = FHE.toBytes32(exhibit.encryptedEra);
        ciphertexts[3] = FHE.toBytes32(exhibit.encryptedCategory);
        
        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptExhibit.selector);
        requestToExhibitId[reqId] = exhibitId;
        
        emit DecryptionRequested(exhibitId);
    }
    
    function decryptExhibit(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 exhibitId = requestToExhibitId[requestId];
        require(exhibitId != 0, "Invalid request");
        
        EncryptedExhibit storage eExhibit = encryptedExhibits[exhibitId];
        DecryptedExhibit storage dExhibit = decryptedExhibits[exhibitId];
        require(!dExhibit.isRevealed, "Already decrypted");
        
        FHE.checkSignatures(requestId, cleartexts, proof);
        
        string[] memory results = abi.decode(cleartexts, (string[]));
        
        dExhibit.title = results[0];
        dExhibit.artist = results[1];
        dExhibit.era = results[2];
        dExhibit.category = results[3];
        dExhibit.isRevealed = true;
        
        if (FHE.isInitialized(encryptedCategoryCount[dExhibit.category]) == false) {
            encryptedCategoryCount[dExhibit.category] = FHE.asEuint32(0);
            categoryList.push(dExhibit.category);
        }
        encryptedCategoryCount[dExhibit.category] = FHE.add(
            encryptedCategoryCount[dExhibit.category], 
            FHE.asEuint32(1)
        );
        
        emit ExhibitDecrypted(exhibitId);
    }
    
    function getDecryptedExhibit(uint256 exhibitId) public view returns (
        string memory title,
        string memory artist,
        string memory era,
        string memory category,
        bool isRevealed
    ) {
        DecryptedExhibit storage e = decryptedExhibits[exhibitId];
        return (e.title, e.artist, e.era, e.category, e.isRevealed);
    }
    
    function getEncryptedCategoryCount(string memory category) public view returns (euint32) {
        return encryptedCategoryCount[category];
    }
    
    function requestCategoryCountDecryption(string memory category) public {
        euint32 count = encryptedCategoryCount[category];
        require(FHE.isInitialized(count), "Category not found");
        
        bytes32[] memory ciphertexts = new bytes32[](1);
        ciphertexts[0] = FHE.toBytes32(count);
        
        uint256 reqId = FHE.requestDecryption(ciphertexts, this.decryptCategoryCount.selector);
        requestToExhibitId[reqId] = bytes32ToUint(keccak256(abi.encodePacked(category)));
    }
    
    function decryptCategoryCount(
        uint256 requestId,
        bytes memory cleartexts,
        bytes memory proof
    ) public {
        uint256 categoryHash = requestToExhibitId[requestId];
        string memory category = getCategoryFromHash(categoryHash);
        
        FHE.checkSignatures(requestId, cleartexts, proof);
        
        uint32 count = abi.decode(cleartexts, (uint32));
    }
    
    function bytes32ToUint(bytes32 b) private pure returns (uint256) {
        return uint256(b);
    }
    
    function getCategoryFromHash(uint256 hash) private view returns (string memory) {
        for (uint i = 0; i < categoryList.length; i++) {
            if (bytes32ToUint(keccak256(abi.encodePacked(categoryList[i]))) == hash) {
                return categoryList[i];
            }
        }
        revert("Category not found");
    }
}