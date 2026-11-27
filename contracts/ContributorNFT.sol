// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// @title ContributorNFT
/// @notice Individual E-WasteChain contributor ERC-721 deployed and minted by a contributor wallet.
contract ContributorNFT is ERC721 {
    string private _tokenUri;

    constructor(
        string memory name_,
        string memory symbol_,
        string memory metadataUri_
    ) ERC721(name_, symbol_) {
        _tokenUri = metadataUri_;
        _safeMint(msg.sender, 1);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return _tokenUri;
    }
}
