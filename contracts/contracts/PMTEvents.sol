// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title PMTEvents
 * @notice In-world event creation, ticketing, and attendance tracking.
 *         Payments in the chain's native token.
 *
 *         Tickets are ERC-1155 tokens (eventId = token type).
 *         Free events supported (ticketPrice = 0).
 *         Platform fee: 5% of ticket sales.
 *         Organiser proceeds accumulate via pull-withdrawal.
 */
contract PMTEvents is ERC1155, Ownable, ReentrancyGuard {

    uint256 public platformFeeBps = 500;  // 5%
    address public feeRecipient;
    uint256 private _nextEventId;

    struct WorldEvent {
        string  name;
        string  description;
        string  worldCoords;    // "x:0,z:0"  in-world location
        string  bannerURI;      // IPFS image
        address organizer;
        uint256 ticketPrice;    // native token, wei (0 = free)
        uint256 maxAttendees;   // 0 = unlimited
        uint256 startTime;
        uint256 endTime;
        uint256 ticketsSold;
        bool    cancelled;
    }

    mapping(uint256 => WorldEvent)              public events;
    mapping(uint256 => mapping(address => bool)) public hasAttended;
    mapping(address => uint256)                 public pendingWithdrawals;

    event EventCreated(uint256 indexed eventId, address indexed organizer, string name, uint256 startTime);
    event TicketPurchased(uint256 indexed eventId, address indexed buyer, uint256 quantity);
    event AttendanceMarked(uint256 indexed eventId, address indexed attendee);
    event EventCancelled(uint256 indexed eventId);
    event RefundIssued(uint256 indexed eventId, address indexed buyer, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);

    error EventNotFound();
    error EventIsCancelled();
    error EventFull();
    error EventEnded();
    error EventNotStarted();
    error AlreadyAttended();
    error NotOrganizer();
    error NoTicket();
    error InsufficientPayment(uint256 sent, uint256 required);
    error TransferFailed();
    error NothingToWithdraw();

    constructor(address _feeRecipient, address _owner)
        ERC1155("https://meta.pmtchain.io/events/{id}.json")
        Ownable(_owner)
    {
        feeRecipient = _feeRecipient;
    }

    /**
     * @notice Create a new in-world event.
     * @param ticketPrice   Native token per ticket (0 = free event)
     * @param maxAttendees  Cap on attendees (0 = unlimited)
     */
    function createEvent(
        string calldata name,
        string calldata description,
        string calldata worldCoords,
        string calldata bannerURI,
        uint256 ticketPrice,
        uint256 maxAttendees,
        uint256 startTime,
        uint256 endTime
    ) external returns (uint256 eventId) {
        require(endTime > startTime,       "End must be after start");
        require(startTime > block.timestamp, "Must be in the future");

        eventId = _nextEventId++;
        events[eventId] = WorldEvent({
            name:          name,
            description:   description,
            worldCoords:   worldCoords,
            bannerURI:     bannerURI,
            organizer:     msg.sender,
            ticketPrice:   ticketPrice,
            maxAttendees:  maxAttendees,
            startTime:     startTime,
            endTime:       endTime,
            ticketsSold:   0,
            cancelled:     false
        });

        emit EventCreated(eventId, msg.sender, name, startTime);
    }

    /**
     * @notice Buy tickets for an event. Send ticketPrice × quantity in native token.
     */
    function buyTickets(uint256 eventId, uint256 quantity) external payable nonReentrant {
        WorldEvent storage e = events[eventId];
        if (e.organizer == address(0))  revert EventNotFound();
        if (e.cancelled)                revert EventIsCancelled();
        if (block.timestamp >= e.endTime) revert EventEnded();
        if (e.maxAttendees > 0 && e.ticketsSold + quantity > e.maxAttendees)
            revert EventFull();

        uint256 totalCost = e.ticketPrice * quantity;
        if (msg.value < totalCost)
            revert InsufficientPayment(msg.value, totalCost);

        if (totalCost > 0) {
            uint256 fee    = (totalCost * platformFeeBps) / 10_000;
            uint256 payout = totalCost - fee;
            pendingWithdrawals[feeRecipient]  += fee;
            pendingWithdrawals[e.organizer]   += payout;
        }

        e.ticketsSold += quantity;
        _mint(msg.sender, eventId, quantity, "");

        // Refund overpayment
        if (msg.value > totalCost) {
            (bool ok,) = payable(msg.sender).call{value: msg.value - totalCost}("");
            if (!ok) revert TransferFailed();
        }

        emit TicketPurchased(eventId, msg.sender, quantity);
    }

    /**
     * @notice Mark a ticket holder as attended. Burns 1 ticket.
     *         Callable by event organizer or contract owner.
     */
    function markAttendance(uint256 eventId, address attendee) external {
        WorldEvent storage e = events[eventId];
        if (e.organizer != msg.sender && owner() != msg.sender) revert NotOrganizer();
        if (hasAttended[eventId][attendee])                      revert AlreadyAttended();
        if (balanceOf(attendee, eventId) == 0)                  revert NoTicket();

        hasAttended[eventId][attendee] = true;
        _burn(attendee, eventId, 1);

        emit AttendanceMarked(eventId, attendee);
    }

    /**
     * @notice Cancel an event. Ticket holders must request refunds manually.
     */
    function cancelEvent(uint256 eventId) external {
        if (events[eventId].organizer != msg.sender) revert NotOrganizer();
        events[eventId].cancelled = true;
        emit EventCancelled(eventId);
    }

    /**
     * @notice Ticket holder gets refund after event cancellation.
     */
    function refundTicket(uint256 eventId) external nonReentrant {
        WorldEvent storage e = events[eventId];
        if (!e.cancelled) revert EventIsCancelled();
        uint256 qty = balanceOf(msg.sender, eventId);
        if (qty == 0) revert NoTicket();

        uint256 refundAmount = e.ticketPrice * qty;
        _burn(msg.sender, eventId, qty);

        // Deduct from organizer's pending (capped at available)
        uint256 available = pendingWithdrawals[e.organizer];
        uint256 actual    = refundAmount > available ? available : refundAmount;
        pendingWithdrawals[e.organizer] -= actual;

        (bool ok,) = payable(msg.sender).call{value: actual}("");
        if (!ok) revert TransferFailed();

        emit RefundIssued(eventId, msg.sender, actual);
    }

    /** @notice Withdraw accumulated native token (organizer proceeds / platform fees). */
    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        pendingWithdrawals[msg.sender] = 0;
        (bool ok,) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert TransferFailed();
        emit Withdrawn(msg.sender, amount);
    }

    // ── View ──────────────────────────────────────────────────────────────────

    function getEvent(uint256 eventId) external view returns (WorldEvent memory) {
        return events[eventId];
    }

    function totalEvents() external view returns (uint256) { return _nextEventId; }
}
