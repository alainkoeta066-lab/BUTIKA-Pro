package com.boutika;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BoutikaDirectTransferPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
