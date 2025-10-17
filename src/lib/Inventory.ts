import {MAX_STACKABLE_ITEM_AMOUNT} from './constants'
import {stripRotation} from './utils'

export class Inventory {
    private slots

    constructor(public width: number, public height: number, existingInventory?: Uint32Array) {
        if (existingInventory) {
            this.slots = existingInventory
        } else {
            this.slots = new Uint32Array(height * width * 2)
        }
    }

    private getItem(x: number, y: number) {
        const position = (x + y * this.width) * 2
        return stripRotation(this.slots[position])
    }

    private getAmount(x: number, y: number) {
        const position = (x + y * this.width) * 2 + 1
        return this.slots[position]
    }

    private setItem(x: number, y: number, item: number, amount: number) {
        const position = (x + y * this.width) * 2
        this.slots[position] = item
        this.slots[position + 1] = amount
    }

    /**
     * Pushes an item into the inventory. Returns the amount that couldn't be pushed to the inventory.
     * Priority: 1) Stack with existing items, 2) Fill empty slots
     */
    public push(item: number, amount: number) {
        // if (amount > MAX_STACKABLE_ITEM_AMOUNT) throw new Error('That amount is bigger than what is possible, you dumb motherfucker!')

        let remainingAmount = amount

        // PHASE 1: Try to stack with existing items first
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                if (remainingAmount <= 0) break

                const existingItem = this.getItem(x, y)
                if (existingItem === item) {
                    const currentAmount = this.getAmount(x, y)
                    const spaceAvailable = MAX_STACKABLE_ITEM_AMOUNT - currentAmount
                    const amountToPush = Math.min(remainingAmount, spaceAvailable)

                    if (amountToPush > 0) {
                        this.setItem(x, y, item, currentAmount + amountToPush)
                        remainingAmount -= amountToPush
                    }
                }
            }
            if (remainingAmount <= 0) break
        }

        // PHASE 2: If there's still remainder, fill empty slots
        if (remainingAmount > 0) {
            for (let y = 0; y < this.height; y++) {
                for (let x = 0; x < this.width; x++) {
                    if (remainingAmount <= 0) break

                    const existingItem = this.getItem(x, y)
                    if (existingItem === 0) {
                        const amountToPush = Math.min(remainingAmount, MAX_STACKABLE_ITEM_AMOUNT)
                        this.setItem(x, y, item, amountToPush)
                        remainingAmount -= amountToPush
                    }
                }
                if (remainingAmount <= 0) break
            }
        }

        return remainingAmount
    }

    private popReturnTuple = [0, 0] as [item: number, amount: number]
    /**
     * Pops an item at the request location. Updates the inventory accordingly.
     */
    public pop(x: number, y: number, amount = 1) {
        const item = this.getItem(x, y)
        const amountAvailable = this.getAmount(x, y)

        if (item === 0 || amountAvailable === 0) {
            this.popReturnTuple[0] = 0
            this.popReturnTuple[1] = 0
            return this.popReturnTuple
        }

        const amountToPop = Math.min(amountAvailable, amount)
        const remainingAmount = amountAvailable - amountToPop

        if (remainingAmount > 0) {
            this.setItem(x, y, item, remainingAmount)
        } else {
            this.setItem(x, y, 0, 0) // Clear the slot
        }

        // Return [item, amountActuallyPopped]
        this.popReturnTuple[0] = item
        this.popReturnTuple[1] = amountToPop
        return this.popReturnTuple
    }

    private peekReturnTuple = [0, 0] as [item: number, amount: number]
    /**
     * Lets you peek at the inventory.
     */
    public peek(x: number, y: number): typeof this.peekReturnTuple {
        const item = this.getItem(x, y)
        const amountAvailable = this.getAmount(x, y)

        // Return [item, totalAmountAtSlot] without modifying anything
        this.peekReturnTuple[0] = item
        this.peekReturnTuple[1] = amountAvailable

        return this.peekReturnTuple
    }

    private indexToCoordsTuble: [x: number, y: number] = [0, 0]
    public indexToCoords(index: number): [number, number] {
        this.indexToCoordsTuble[0] = index % this.width
        this.indexToCoordsTuble[1] = Math.floor(index / this.width)
        return this.indexToCoordsTuble
    }

    public move(fromX: number, fromY: number, toX: number, toY: number): number {
        const [fromItem, fromAmount] = this.peek(fromX, fromY)
        const [toItem, toAmount] = this.peek(toX, toY)
        let remainingFromItems = fromAmount

        if (toItem === 0) {
            // Moving to empty slot - move all items
            this.setItem(fromX, fromY, 0, 0)
            this.setItem(toX, toY, fromItem, fromAmount)
            remainingFromItems = 0
        } else if (fromItem === toItem) {
            // Same item type - try to stack
            const totalAmount = fromAmount + toAmount

            if (totalAmount <= MAX_STACKABLE_ITEM_AMOUNT) {
                // All items fit in destination
                this.setItem(fromX, fromY, 0, 0)
                this.setItem(toX, toY, fromItem, totalAmount)
                remainingFromItems = 0
            } else {
                // Partial move - fill destination to max, keep remainder in source
                const amountMoved = MAX_STACKABLE_ITEM_AMOUNT - toAmount
                this.setItem(fromX, fromY, fromItem, fromAmount - amountMoved)
                this.setItem(toX, toY, fromItem, MAX_STACKABLE_ITEM_AMOUNT)
                remainingFromItems = fromAmount - amountMoved
            }
        } else {
            this.setItem(fromX, fromY, toItem, toAmount)
            this.setItem(toX, toY, fromItem, fromAmount)
            remainingFromItems = 0
        }
        // else: different item types, can't move (remainingFromItems stays as fromAmount)

        return remainingFromItems
    }

    // Reusable object to avoid allocations
    private iteratorResult = {x: 0, y: 0, item: 0, amount: 0}

    /**
     * Iterator that yields the same object with updated values for all slots
     * Truly zero-allocation after initial setup
     */
    public *iterate() {
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                const position = (x + y * this.width) * 2
                this.iteratorResult.x = x
                this.iteratorResult.y = y
                this.iteratorResult.item = this.slots[position]
                this.iteratorResult.amount = this.slots[position + 1]
                yield this.iteratorResult
            }
        }
    }

    /**
     * Makes the inventory iterable with for...of loops
     * Defaults to non-empty slots only
     */
    public *[Symbol.iterator]() {
        yield* this.iterate()
    }
}

/**
 * Iterator that yields only non-empty slots using the same reused object
 */
// public *iterateNonEmpty() {
//     for (let y = 0; y < this.height; y++) {
//         for (let x = 0; x < this.width; x++) {
//             const position = (x + y * this.width) * 2
//             const item = this.slots[position]
//             if (item !== 0) {
//                 this.iteratorResult.x = x
//                 this.iteratorResult.y = y
//                 this.iteratorResult.item = item
//                 this.iteratorResult.amount = this.slots[position + 1]
//                 yield this.iteratorResult
//             }
//         }
//     }
// }

/**
 * Iterator that yields only specific item type using the same reused object
 */
// public *iterateItem(targetItem: number) {
//     for (let y = 0; y < this.height; y++) {
//         for (let x = 0; x < this.width; x++) {
//             const position = (x + y * this.width) * 2
//             const item = this.slots[position]
//             if (item === targetItem) {
//                 this.iteratorResult.x = x
//                 this.iteratorResult.y = y
//                 this.iteratorResult.item = item
//                 this.iteratorResult.amount = this.slots[position + 1]
//                 yield this.iteratorResult
//             }
//         }
//     }
// }
