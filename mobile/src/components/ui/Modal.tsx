// React Native's Modal, counted while it's open, so the Daily Challenge banner
// can wait instead of showing behind it. Import it from here, not react-native.

import React, { useEffect } from 'react';
import { Modal as NativeModal, type ModalProps } from 'react-native';

let open = 0;
/** A pop-up covers the screen right now. */
export const popupOpen = (): boolean => open > 0;

export function Modal(props: ModalProps) {
    const visible = props.visible !== false;
    useEffect(() => {
        if (!visible) return;
        open += 1;
        return () => {
            open -= 1;
        };
    }, [visible]);
    return <NativeModal {...props} />;
}
