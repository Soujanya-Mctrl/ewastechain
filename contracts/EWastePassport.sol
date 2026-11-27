// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

contract EWastePassport is ERC721 {
    enum State {
        None,
        Registered,
        Collected,
        Submitted,
        Pending,
        Disputed,
        Accepted,
        Invalid
    }

    struct Claim {
        address owner;
        State state;
        bytes32 evidence;
        uint32 version;
        uint64 deadline;
        bool minted;
    }

    error AccessDenied();
    error BadConfiguration();
    error EvidenceRequired();
    error InvalidState(State expected, State actual);
    error NonTransferable();
    error VersionMismatch(uint32 expected, uint32 actual);
    error WindowOpen(uint64 deadline);
    error WindowClosed(uint64 deadline);

    address public immutable collector;
    address public immutable recycler;
    address public immutable reviewer;
    address public immutable resolver;
    uint64 public immutable windowSeconds;
    uint256 public nextId = 1;

    mapping(uint256 => Claim) public claims;

    string private imageUri;

    event Registered(uint256 indexed claimId, address indexed owner);
    event Collected(uint256 indexed claimId, address indexed collector);
    event Submitted(uint256 indexed claimId, uint32 indexed version, bytes32 evidence);
    event Reviewed(uint256 indexed claimId, uint32 indexed version, uint64 deadline);
    event EvidenceRejected(uint256 indexed claimId, uint32 indexed version, bytes32 reason);
    event Challenged(uint256 indexed claimId, uint32 indexed version, bytes32 reason);
    event Resolved(uint256 indexed claimId, uint32 indexed version, bool accepted);
    event Finalized(uint256 indexed claimId, uint32 indexed version);
    event PassportMinted(uint256 indexed claimId, address indexed owner);
    event Invalidated(uint256 indexed claimId, uint32 indexed version, bytes32 reason);

    constructor(
        address collector_,
        address recycler_,
        address reviewer_,
        address resolver_,
        uint64 windowSeconds_,
        string memory metadataUri_
    ) ERC721("E-WasteChain Passport", "EWC") {
        if (
            collector_ == address(0) || recycler_ == address(0) || reviewer_ == address(0)
                || resolver_ == address(0) || windowSeconds_ == 0 || bytes(metadataUri_).length == 0
                || collector_ == recycler_ || collector_ == reviewer_ || collector_ == resolver_
                || recycler_ == reviewer_ || recycler_ == resolver_ || reviewer_ == resolver_
        ) revert BadConfiguration();

        collector = collector_;
        recycler = recycler_;
        reviewer = reviewer_;
        resolver = resolver_;
        windowSeconds = windowSeconds_;
        imageUri = metadataUri_;
    }

    function register() external returns (uint256 claimId) {
        if (msg.sender == collector || msg.sender == recycler || msg.sender == reviewer || msg.sender == resolver) {
            revert AccessDenied();
        }
        claimId = nextId++;
        claims[claimId] = Claim(msg.sender, State.Registered, bytes32(0), 0, 0, false);
        emit Registered(claimId, msg.sender);
    }

    function collect(uint256 claimId) external {
        if (msg.sender != collector) revert AccessDenied();
        Claim storage claim = claims[claimId];
        _requireState(claim, State.Registered);
        claim.state = State.Collected;
        emit Collected(claimId, msg.sender);
    }

    function submit(uint256 claimId, uint32 expectedVersion, bytes32 evidence) external {
        if (msg.sender != recycler) revert AccessDenied();
        if (evidence == bytes32(0)) revert EvidenceRequired();
        Claim storage claim = claims[claimId];
        _requireVersion(claim, expectedVersion);
        if (claim.state != State.Collected && claim.state != State.Invalid) {
            revert InvalidState(State.Collected, claim.state);
        }
        if (claim.minted) revert NonTransferable();
        claim.version++;
        claim.evidence = evidence;
        claim.deadline = 0;
        claim.state = State.Submitted;
        emit Submitted(claimId, claim.version, evidence);
    }

    function review(uint256 claimId, uint32 expectedVersion) external {
        if (msg.sender != reviewer) revert AccessDenied();
        Claim storage claim = claims[claimId];
        _requireVersion(claim, expectedVersion);
        _requireState(claim, State.Submitted);
        claim.deadline = uint64(block.timestamp) + windowSeconds;
        claim.state = State.Pending;
        emit Reviewed(claimId, claim.version, claim.deadline);
    }

    function rejectEvidence(uint256 claimId, uint32 expectedVersion, bytes32 reason) external {
        if (msg.sender != reviewer) revert AccessDenied();
        if (reason == bytes32(0)) revert EvidenceRequired();
        Claim storage claim = claims[claimId];
        _requireVersion(claim, expectedVersion);
        _requireState(claim, State.Submitted);
        claim.state = State.Invalid;
        emit EvidenceRejected(claimId, claim.version, reason);
    }

    function challenge(uint256 claimId, uint32 expectedVersion, bytes32 reason) external {
        if (reason == bytes32(0)) revert EvidenceRequired();
        Claim storage claim = claims[claimId];
        _requireVersion(claim, expectedVersion);
        if (msg.sender != claim.owner) revert AccessDenied();
        _requireState(claim, State.Pending);
        if (block.timestamp > claim.deadline) revert WindowClosed(claim.deadline);
        claim.state = State.Disputed;
        emit Challenged(claimId, claim.version, reason);
    }

    function resolve(uint256 claimId, uint32 expectedVersion, bool accepted) external {
        if (msg.sender != resolver) revert AccessDenied();
        Claim storage claim = claims[claimId];
        _requireVersion(claim, expectedVersion);
        _requireState(claim, State.Disputed);
        claim.state = accepted ? State.Accepted : State.Invalid;
        emit Resolved(claimId, claim.version, accepted);
    }

    function finalize(uint256 claimId, uint32 expectedVersion) external {
        Claim storage claim = claims[claimId];
        _requireVersion(claim, expectedVersion);
        _requireState(claim, State.Pending);
        if (block.timestamp <= claim.deadline) revert WindowOpen(claim.deadline);
        claim.state = State.Accepted;
        emit Finalized(claimId, claim.version);
    }

    function mint(uint256 claimId, uint32 expectedVersion) external {
        Claim storage claim = claims[claimId];
        _requireVersion(claim, expectedVersion);
        _requireState(claim, State.Accepted);
        if (claim.minted) revert NonTransferable();
        claim.minted = true;
        _safeMint(claim.owner, claimId);
        emit PassportMinted(claimId, claim.owner);
    }

    function invalidate(uint256 claimId, uint32 expectedVersion, bytes32 reason) external {
        if (msg.sender != resolver) revert AccessDenied();
        if (reason == bytes32(0)) revert EvidenceRequired();
        Claim storage claim = claims[claimId];
        _requireVersion(claim, expectedVersion);
        _requireState(claim, State.Accepted);
        claim.state = State.Invalid;
        emit Invalidated(claimId, claim.version, reason);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        Claim storage claim = claims[tokenId];
        bytes memory metadata = abi.encodePacked(
            '{"name":"E-WasteChain Passport #',
            Strings.toString(tokenId),
            '","description":"Synthetic testnet passport for an accountable recycling claim. Current validity is read from the contract.","image":"',
            imageUri,
            '","attributes":[{"trait_type":"Evidence version","value":',
            Strings.toString(claim.version),
            '},{"trait_type":"Claim state","value":',
            Strings.toString(uint256(claim.state)),
            "}]}"
        );
        return string.concat("data:application/json;base64,", Base64.encode(metadata));
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        if (_ownerOf(tokenId) != address(0)) revert NonTransferable();
        return super._update(to, tokenId, auth);
    }

    function _requireState(Claim storage claim, State expected) private view {
        if (claim.state != expected) revert InvalidState(expected, claim.state);
    }

    function _requireVersion(Claim storage claim, uint32 expected) private view {
        if (claim.version != expected) revert VersionMismatch(expected, claim.version);
    }
}
