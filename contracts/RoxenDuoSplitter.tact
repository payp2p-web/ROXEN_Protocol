// ROXEN DUO Atomic Jetton Splitter Blueprint (TON Tact)
// Handles exact 0.25 GRAM split on-chain when deployed and initialized:
// - 0.10 GRAM -> Direct Referrer (if provided & active)
// - 0.05 GRAM -> 2nd-Level Upline (if provided & active)
// - 0.10 GRAM (plus any unallocated upline fallback) -> Admin Protocol Wallet
//
// Deploy using Blueprint / Tact CLI and store the resulting contract address in:
// Admin Panel -> Protocol Settings -> DUO Smart Contract Address.

import "@stdlib/deploy";
import "@stdlib/ownable";

message SetJettonWallet {
    gramJettonWallet: Address;
}

message SetProtocolWallet {
    protocolWallet: Address;
}

// Jetton TransferNotification (TEP-74)
message(0x7362d09c) TokenNotification {
    queryId: Int as uint64;
    amount: Int as coins;
    from: Address;
    forwardPayload: Slice as remaining;
}

// Jetton Transfer (TEP-74)
message(0xf8a7ea5) TokenTransfer {
    queryId: Int as uint64;
    amount: Int as coins;
    destination: Address;
    responseDestination: Address;
    customPayload: Cell?;
    forwardTonAmount: Int as coins;
    forwardPayload: Slice as remaining;
}

contract RoxenDuoSplitter with Deployable, Ownable {
    owner: Address;
    protocolWallet: Address;
    gramJettonWallet: Address;
    duoPriceRaw: Int as coins;
    directShareRaw: Int as coins;
    secondShareRaw: Int as coins;

    init(
        owner: Address,
        protocolWallet: Address,
        gramJettonWallet: Address,
        duoPriceRaw: Int,
        directShareRaw: Int,
        secondShareRaw: Int
    ) {
        self.owner = owner;
        self.protocolWallet = protocolWallet;
        self.gramJettonWallet = gramJettonWallet;
        self.duoPriceRaw = duoPriceRaw;
        self.directShareRaw = directShareRaw;
        self.secondShareRaw = secondShareRaw;
    }

    receive(msg: SetJettonWallet) {
        self.requireOwner();
        self.gramJettonWallet = msg.gramJettonWallet;
    }

    receive(msg: SetProtocolWallet) {
        self.requireOwner();
        self.protocolWallet = msg.protocolWallet;
    }

    receive(msg: TokenNotification) {
        // Accept only transfers from the configured GRAM Jetton wallet
        require(sender() == self.gramJettonWallet, "Invalid Jetton wallet sender");
        require(msg.amount == self.duoPriceRaw, "Exact 0.25 GRAM payment required");

        let directAddr: Address? = null;
        let secondAddr: Address? = null;

        if (msg.forwardPayload.bits() >= 2) {
            let hasDirect: Bool = msg.forwardPayload.loadBit();
            if (hasDirect) {
                directAddr = msg.forwardPayload.loadAddress();
            }
            let hasSecond: Bool = msg.forwardPayload.loadBit();
            if (hasSecond) {
                secondAddr = msg.forwardPayload.loadAddress();
            }
        }

        let poolAmount: Int = self.duoPriceRaw;

        if (directAddr != null) {
            poolAmount = poolAmount - self.directShareRaw;
            send(SendParameters{
                to: self.gramJettonWallet,
                value: ton("0.04"),
                mode: SendPayGasSeparately,
                body: TokenTransfer{
                    queryId: msg.queryId,
                    amount: self.directShareRaw,
                    destination: directAddr!!,
                    responseDestination: msg.from,
                    customPayload: null,
                    forwardTonAmount: 1,
                    forwardPayload: emptySlice()
                }.toCell()
            });
        }

        if (secondAddr != null) {
            poolAmount = poolAmount - self.secondShareRaw;
            send(SendParameters{
                to: self.gramJettonWallet,
                value: ton("0.04"),
                mode: SendPayGasSeparately,
                body: TokenTransfer{
                    queryId: msg.queryId,
                    amount: self.secondShareRaw,
                    destination: secondAddr!!,
                    responseDestination: msg.from,
                    customPayload: null,
                    forwardTonAmount: 1,
                    forwardPayload: emptySlice()
                }.toCell()
            });
        }

        send(SendParameters{
            to: self.gramJettonWallet,
            value: ton("0.04"),
            mode: SendPayGasSeparately,
            body: TokenTransfer{
                queryId: msg.queryId,
                amount: poolAmount,
                destination: self.protocolWallet,
                responseDestination: msg.from,
                customPayload: null,
                forwardTonAmount: 1,
                forwardPayload: emptySlice()
            }.toCell()
        });
    }

    get fun config(): (Address, Address, Int, Int, Int) {
        return (self.protocolWallet, self.gramJettonWallet, self.duoPriceRaw, self.directShareRaw, self.secondShareRaw);
    }
}
