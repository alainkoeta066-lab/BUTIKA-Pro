package com.boutika;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothServerSocket;
import android.bluetooth.BluetoothSocket;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.net.wifi.p2p.WifiP2pConfig;
import android.net.wifi.p2p.WifiP2pDevice;
import android.net.wifi.p2p.WifiP2pDeviceList;
import android.net.wifi.p2p.WifiP2pInfo;
import android.net.wifi.p2p.WifiP2pManager;
import android.os.Build;
import android.os.Looper;
import android.os.StatFs;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

@CapacitorPlugin(
    name = "BoutikaDirectTransfer",
    permissions = {
        @Permission(alias = "wifiP2pLegacy", strings = {Manifest.permission.ACCESS_FINE_LOCATION}),
        @Permission(alias = "nearbyWifi", strings = {"android.permission.NEARBY_WIFI_DEVICES"}),
        @Permission(alias = "camera", strings = {Manifest.permission.CAMERA}),
        @Permission(alias = "bluetoothLegacy", strings = {
            Manifest.permission.BLUETOOTH,
            Manifest.permission.BLUETOOTH_ADMIN
        }),
        @Permission(alias = "bluetoothModern", strings = {
            "android.permission.BLUETOOTH_SCAN",
            "android.permission.BLUETOOTH_CONNECT",
            "android.permission.BLUETOOTH_ADVERTISE"
        })
    }
)
public class BoutikaDirectTransferPlugin extends Plugin {
    private static final String NSD_SERVICE_TYPE = "_boutika._tcp.";
    private static final UUID BT_RFCOMM_UUID =
        UUID.fromString("8f1d45b8-7e4b-4b88-9c31-6d4b7a330101");
    private static final String BT_SERVICE_NAME = "BoutikaDirectTransfer";

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final Object ioLock = new Object();

    private ServerSocket tcpServerSocket;
    private Socket activeTcpSocket;
    private BluetoothServerSocket btServerSocket;
    private BluetoothSocket activeBtSocket;
    private volatile DataInputStream activeIn;
    private DataOutputStream activeOut;
    private volatile boolean hostingActive = false;
    private volatile boolean connected = false;

    private NsdManager nsdManager;
    private NsdManager.RegistrationListener nsdRegListener;
    private NsdManager.DiscoveryListener nsdDiscListener;

    private WifiP2pManager p2pManager;
    private WifiP2pManager.Channel p2pChannel;
    private BroadcastReceiver p2pReceiver;
    private boolean p2pReceiverRegistered = false;

    private final List<JSObject> discoveredPeers = new ArrayList<>();

    private BluetoothAdapter getBluetoothAdapter() {
        BluetoothManager bm =
            (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return bm != null ? bm.getAdapter() : null;
    }

    @Override
    public void load() {
        try {
            Context ctx = getContext();
            if (ctx == null) return;
            nsdManager = (NsdManager) ctx.getSystemService(Context.NSD_SERVICE);
            p2pManager = (WifiP2pManager) ctx.getSystemService(Context.WIFI_P2P_SERVICE);
            if (p2pManager != null) {
                p2pChannel = p2pManager.initialize(ctx, Looper.getMainLooper(), null);
            }
        } catch (Throwable ignored) {
            nsdManager = null;
            p2pManager = null;
            p2pChannel = null;
        }
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void getCapabilities(PluginCall call) {
        Context ctx = getContext();
        PackageManager pm = ctx.getPackageManager();
        boolean wifiDirect =
            p2pManager != null && pm.hasSystemFeature(PackageManager.FEATURE_WIFI_DIRECT);
        WifiManager wm = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        boolean wifiEnabled = wm != null && wm.isWifiEnabled();
        BluetoothAdapter bt = getBluetoothAdapter();
        boolean btSupported = bt != null && pm.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH);
        boolean btEnabled = false;
        if (bt != null) {
            try {
                btEnabled = bt.isEnabled();
            } catch (SecurityException ignored) {
            }
        }

        JSObject res = new JSObject();
        res.put("wifiDirectSupported", wifiDirect);
        res.put("wifiLanSupported", true);
        res.put("bluetoothSupported", btSupported);
        res.put("bluetoothEnabled", btEnabled);
        res.put("wifiEnabled", wifiEnabled);
        res.put("sdkInt", Build.VERSION.SDK_INT);
        res.put("deviceName", Build.MANUFACTURER + " " + Build.MODEL);
        call.resolve(res);
    }

    @PluginMethod
    public void getAvailableStorageBytes(PluginCall call) {
        try {
            StatFs statFs = new StatFs(getContext().getFilesDir().getAbsolutePath());
            long available = statFs.getAvailableBytes();
            long total = statFs.getTotalBytes();
            JSObject res = new JSObject();
            res.put("availableBytes", available);
            res.put("totalBytes", total);
            res.put("path", getContext().getFilesDir().getAbsolutePath());
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Impossible de lire l'espace de stockage disponible: " + e.getMessage());
        }
    }

    @PluginMethod
    public void requestTransferPermissions(PluginCall call) {
        List<String> aliases = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33) {
            if (getPermissionState("nearbyWifi") != PermissionState.GRANTED) {
                aliases.add("nearbyWifi");
            }
        } else if (ContextCompat.checkSelfPermission(
                getContext(), Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) {
            aliases.add("wifiP2pLegacy");
        }

        if (Build.VERSION.SDK_INT >= 31) {
            if (getPermissionState("bluetoothModern") != PermissionState.GRANTED) {
                aliases.add("bluetoothModern");
            }
        } else if (getPermissionState("bluetoothLegacy") != PermissionState.GRANTED) {
            aliases.add("bluetoothLegacy");
        }

        if (aliases.isEmpty()) {
            JSObject ok = new JSObject();
            ok.put("granted", true);
            ok.put("missingPermissions", new JSArray());
            call.resolve(ok);
            return;
        }

        requestPermissionForAliases(
            aliases.toArray(new String[0]),
            call,
            "onTransferPermissionsResult"
        );
    }

    @PluginMethod
    public void requestCameraPermission(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            JSObject ok = new JSObject();
            ok.put("granted", true);
            call.resolve(ok);
            return;
        }
        requestPermissionForAlias("camera", call, "onCameraPermissionResult");
    }

    @PermissionCallback
    private void onCameraPermissionResult(PluginCall call) {
        JSObject res = new JSObject();
        res.put("granted", getPermissionState("camera") == PermissionState.GRANTED);
        call.resolve(res);
    }

    @PermissionCallback
    private void onTransferPermissionsResult(PluginCall call) {
        List<String> missing = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33) {
            if (getPermissionState("nearbyWifi") != PermissionState.GRANTED) {
                missing.add("NEARBY_WIFI_DEVICES");
            }
        } else if (ContextCompat.checkSelfPermission(
                getContext(), Manifest.permission.ACCESS_FINE_LOCATION)
                != PackageManager.PERMISSION_GRANTED) {
            missing.add("ACCESS_FINE_LOCATION");
        }
        if (Build.VERSION.SDK_INT >= 31) {
            if (getPermissionState("bluetoothModern") != PermissionState.GRANTED) {
                missing.add("BLUETOOTH_SCAN/CONNECT");
            }
        }
        JSObject res = new JSObject();
        res.put("granted", missing.isEmpty());
        res.put("missingPermissions", new JSArray(missing));
        call.resolve(res);
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void startSenderHost(PluginCall call) {
        String sessionId = call.getString("sessionId", "XFER");
        String boutiquePreviewName = call.getString("boutiquePreviewName", "Boutique BOUTIKA");
        stopAllInternal();
        hostingActive = true;

        executor.execute(() -> {
            try {
                tcpServerSocket = new ServerSocket(0);
                int port = tcpServerSocket.getLocalPort();

                JSArray endpoints = new JSArray();
                String lanIp = findLocalIpv4Address();

                // 1. Démarrer groupe Wi-Fi Direct si disponible (hors ligne sans routeur)
                if (p2pManager != null && p2pChannel != null) {
                    registerP2pReceiver();
                    try {
                        p2pManager.removeGroup(p2pChannel, new WifiP2pManager.ActionListener() {
                            @Override
                            public void onSuccess() {
                                try {
                                    p2pManager.createGroup(p2pChannel, null);
                                } catch (SecurityException ignored) {
                                }
                            }
                            @Override
                            public void onFailure(int reason) {
                                try {
                                    p2pManager.createGroup(p2pChannel, null);
                                } catch (SecurityException ignored) {
                                }
                            }
                        });
                    } catch (SecurityException ignored) {
                    }
                    JSObject p2pEp = new JSObject();
                    p2pEp.put("transport", "wifi_p2p");
                    p2pEp.put("label", "Wi-Fi Direct (sans Internet)");
                    p2pEp.put("host", "192.168.49.1");
                    p2pEp.put("port", port);
                    p2pEp.put("serviceName", sessionId);
                    endpoints.put(p2pEp);
                }

                // 2. Exposer le socket TCP local (Wi-Fi local / Point d'accès) + mDNS NSD
                if (lanIp != null) {
                    JSObject lanEp = new JSObject();
                    lanEp.put("transport", "wifi_lan");
                    lanEp.put("label", "Wi-Fi local (" + lanIp + ":" + port + ")");
                    lanEp.put("host", lanIp);
                    lanEp.put("port", port);
                    lanEp.put("serviceName", sessionId);
                    endpoints.put(lanEp);
                }
                registerNsdService(sessionId, boutiquePreviewName, port);

                // 3. Fallback Bluetooth RFCOMM
                BluetoothAdapter bt = getBluetoothAdapter();
                if (bt != null && bt.isEnabled()) {
                    try {
                        btServerSocket = bt.listenUsingRfcommWithServiceRecord(BT_SERVICE_NAME, BT_RFCOMM_UUID);
                        JSObject btEp = new JSObject();
                        btEp.put("transport", "bluetooth_rfcomm");
                        btEp.put("label", "Bluetooth direct");
                        btEp.put("serviceName", BT_SERVICE_NAME);
                        try {
                            String addr = bt.getAddress();
                            if (addr != null && !addr.isEmpty() && !"02:00:00:00:00:00".equals(addr)) {
                                btEp.put("deviceAddress", addr);
                            }
                        } catch (SecurityException ignored) {
                        }
                        endpoints.put(btEp);
                        executor.execute(this::acceptBluetoothLoop);
                    } catch (Exception ignored) {
                    }
                }

                executor.execute(this::acceptTcpLoop);

                JSObject result = new JSObject();
                result.put("deviceName", Build.MANUFACTURER + " " + Build.MODEL);
                result.put("endpoints", endpoints);
                call.resolve(result);
            } catch (Exception e) {
                hostingActive = false;
                call.reject("Impossible de démarrer l'hébergement local: " + e.getMessage());
            }
        });
    }

    private void acceptTcpLoop() {
        while (hostingActive && tcpServerSocket != null && !tcpServerSocket.isClosed()) {
            try {
                Socket client = tcpServerSocket.accept();
                DataInputStream streamIn = new DataInputStream(client.getInputStream());
                DataOutputStream streamOut = new DataOutputStream(client.getOutputStream());
                synchronized (ioLock) {
                    if (activeTcpSocket != null) {
                        try {
                            activeTcpSocket.close();
                        } catch (IOException ignored) {}
                    }
                    activeTcpSocket = client;
                    activeIn = streamIn;
                    activeOut = streamOut;
                    connected = true;
                }
                emitConnectionState(true, "wifi_lan", "Client connecté");
                executor.execute(() -> readFramesLoop(streamIn, "wifi_lan"));
            } catch (IOException e) {
                if (hostingActive) {
                    emitConnectionState(false, "wifi_lan", e.getMessage());
                }
                break;
            }
        }
    }

    private void acceptBluetoothLoop() {
        while (hostingActive && btServerSocket != null) {
            try {
                BluetoothSocket client = btServerSocket.accept();
                DataInputStream streamIn = new DataInputStream(client.getInputStream());
                DataOutputStream streamOut = new DataOutputStream(client.getOutputStream());
                synchronized (ioLock) {
                    if (activeBtSocket != null) {
                        try {
                            activeBtSocket.close();
                        } catch (IOException ignored) {}
                    }
                    activeBtSocket = client;
                    activeIn = streamIn;
                    activeOut = streamOut;
                    connected = true;
                }
                emitConnectionState(true, "bluetooth_rfcomm", "Client Bluetooth connecté");
                executor.execute(() -> readFramesLoop(streamIn, "bluetooth_rfcomm"));
            } catch (IOException e) {
                break;
            }
        }
    }

    @PluginMethod
    public void stopSenderHost(PluginCall call) {
        stopAllInternal();
        call.resolve();
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void discoverNearbySenders(PluginCall call) {
        int timeoutMs = call.getInt("timeoutMs", 4000);
        discoveredPeers.clear();

        if (nsdManager != null) {
            startNsdDiscovery();
        }
        if (p2pManager != null && p2pChannel != null) {
            registerP2pReceiver();
            try {
                p2pManager.discoverPeers(p2pChannel, new WifiP2pManager.ActionListener() {
                    @Override
                    public void onSuccess() {}
                    @Override
                    public void onFailure(int reason) {}
                });
            } catch (SecurityException ignored) {
            }
        }
        BluetoothAdapter bt = getBluetoothAdapter();
        if (bt != null && bt.isEnabled()) {
            try {
                Set<BluetoothDevice> bonded = bt.getBondedDevices();
                if (bonded != null) {
                    for (BluetoothDevice dev : bonded) {
                        JSObject peer = new JSObject();
                        peer.put("peerId", "bt-" + dev.getAddress());
                        peer.put("deviceName", dev.getName() != null ? dev.getName() : dev.getAddress());
                        peer.put("transport", "bluetooth_rfcomm");
                        peer.put("deviceAddress", dev.getAddress());
                        addUniquePeer(peer);
                    }
                }
            } catch (SecurityException ignored) {
            }
        }

        executor.execute(() -> {
            try {
                Thread.sleep(Math.min(Math.max(timeoutMs, 1000), 8000));
            } catch (InterruptedException ignored) {
            }
            stopNsdDiscovery();
            JSObject out = new JSObject();
            JSArray arr = new JSArray();
            synchronized (discoveredPeers) {
                for (JSObject p : discoveredPeers) {
                    arr.put(p);
                }
            }
            out.put("peers", arr);
            call.resolve(out);
        });
    }

    @SuppressLint("MissingPermission")
    private String resolveWifiP2pTargetHost(String deviceAddress, String fallbackHost) {
        if (deviceAddress == null || deviceAddress.isEmpty() || p2pManager == null || p2pChannel == null) {
            return fallbackHost;
        }
        AtomicReference<String> resolvedHost = new AtomicReference<>(fallbackHost);
        CountDownLatch latch = new CountDownLatch(1);

        BroadcastReceiver tempReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent intent) {
                if (!WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION.equals(intent.getAction())) {
                    return;
                }
                p2pManager.requestConnectionInfo(p2pChannel, (WifiP2pInfo info) -> {
                    if (info != null && info.groupFormed && info.groupOwnerAddress != null) {
                        resolvedHost.set(info.groupOwnerAddress.getHostAddress());
                        latch.countDown();
                    }
                });
            }
        };

        try {
            IntentFilter filter = new IntentFilter(WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION);
            ContextCompat.registerReceiver(
                getContext(), tempReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED
            );

            WifiP2pConfig config = new WifiP2pConfig();
            config.deviceAddress = deviceAddress;
            p2pManager.connect(p2pChannel, config, new WifiP2pManager.ActionListener() {
                @Override
                public void onSuccess() {
                    p2pManager.requestConnectionInfo(p2pChannel, (WifiP2pInfo info) -> {
                        if (info != null && info.groupFormed && info.groupOwnerAddress != null) {
                            resolvedHost.set(info.groupOwnerAddress.getHostAddress());
                            latch.countDown();
                        }
                    });
                }
                @Override
                public void onFailure(int reason) {
                    latch.countDown();
                }
            });
            latch.await(7, TimeUnit.SECONDS);
        } catch (Exception ignored) {
        } finally {
            try {
                getContext().unregisterReceiver(tempReceiver);
            } catch (Exception ignored) {
            }
        }
        return resolvedHost.get();
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void connectToSender(PluginCall call) {
        String transport = call.getString("transport", "wifi_lan");
        String host = call.getString("host", "");
        int port = call.getInt("port", 0);
        String deviceAddress = call.getString("deviceAddress", "");

        executor.execute(() -> {
            try {
                if ("bluetooth_rfcomm".equals(transport)) {
                    BluetoothAdapter bt = getBluetoothAdapter();
                    if (bt == null || !bt.isEnabled() || deviceAddress == null || deviceAddress.isEmpty()) {
                        call.reject("Adresse Bluetooth manquante ou Bluetooth désactivé.");
                        return;
                    }
                    BluetoothDevice device = bt.getRemoteDevice(deviceAddress);
                    BluetoothSocket sock = device.createRfcommSocketToServiceRecord(BT_RFCOMM_UUID);
                    bt.cancelDiscovery();
                    sock.connect();
                    DataInputStream streamIn = new DataInputStream(sock.getInputStream());
                    DataOutputStream streamOut = new DataOutputStream(sock.getOutputStream());
                    synchronized (ioLock) {
                        if (activeBtSocket != null) {
                            try {
                                activeBtSocket.close();
                            } catch (IOException ignored) {}
                        }
                        activeBtSocket = sock;
                        activeIn = streamIn;
                        activeOut = streamOut;
                        connected = true;
                    }
                    executor.execute(() -> readFramesLoop(streamIn, "bluetooth_rfcomm"));
                    JSObject ok = new JSObject();
                    ok.put("connected", true);
                    ok.put("transport", "bluetooth_rfcomm");
                    ok.put("peerLabel", deviceAddress);
                    call.resolve(ok);
                    return;
                }

                String effectiveHost = host;
                if ("wifi_p2p".equals(transport)) {
                    effectiveHost = resolveWifiP2pTargetHost(deviceAddress, host != null && !host.isEmpty() ? host : "192.168.49.1");
                }

                if (effectiveHost == null || effectiveHost.isEmpty() || port <= 0) {
                    call.reject("Adresse locale ou port invalide.");
                    return;
                }
                Socket socket = new Socket();
                socket.connect(new InetSocketAddress(effectiveHost, port), 8000);
                DataInputStream streamIn = new DataInputStream(socket.getInputStream());
                DataOutputStream streamOut = new DataOutputStream(socket.getOutputStream());
                synchronized (ioLock) {
                    if (activeTcpSocket != null) {
                        try {
                            activeTcpSocket.close();
                        } catch (IOException ignored) {}
                    }
                    activeTcpSocket = socket;
                    activeIn = streamIn;
                    activeOut = streamOut;
                    connected = true;
                }
                executor.execute(() -> readFramesLoop(streamIn, transport));
                JSObject ok = new JSObject();
                ok.put("connected", true);
                ok.put("transport", transport);
                ok.put("peerLabel", effectiveHost + ":" + port);
                call.resolve(ok);
            } catch (Exception e) {
                synchronized (ioLock) {
                    if (activeTcpSocket == null && activeBtSocket == null) {
                        connected = false;
                    }
                }
                call.reject("Connexion directe impossible: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void sendFramedMessage(PluginCall call) {
        String payloadJson = call.getString("payloadJson", "");
        if (!connected || activeOut == null) {
            call.reject("Aucune connexion locale active.");
            return;
        }
        executor.execute(() -> {
            try {
                byte[] bytes = payloadJson.getBytes(StandardCharsets.UTF_8);
                synchronized (ioLock) {
                    if (!connected || activeOut == null) {
                        throw new IOException("Canal local fermé.");
                    }
                    activeOut.writeInt(bytes.length);
                    activeOut.write(bytes);
                    activeOut.flush();
                }
                JSObject ok = new JSObject();
                ok.put("ok", true);
                call.resolve(ok);
            } catch (IOException e) {
                connected = false;
                emitConnectionState(false, null, e.getMessage());
                call.reject("Erreur d'envoi local: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        stopAllInternal();
        call.resolve();
    }

    private void readFramesLoop(DataInputStream in, String transport) {
        try {
            while (connected && in == activeIn) {
                int len = in.readInt();
                if (len <= 0 || len > 16 * 1024 * 1024) {
                    break;
                }
                byte[] buf = new byte[len];
                in.readFully(buf);
                String json = new String(buf, StandardCharsets.UTF_8);
                JSObject ev = new JSObject();
                ev.put("payloadJson", json);
                notifyListeners("messageReceived", ev);
            }
        } catch (IOException e) {
            synchronized (ioLock) {
                if (in == activeIn) {
                    connected = false;
                    emitConnectionState(false, transport, "Liaison interrompue");
                }
            }
        }
    }

    private void emitConnectionState(boolean isConnected, String transport, String reason) {
        JSObject ev = new JSObject();
        ev.put("connected", isConnected);
        if (transport != null) ev.put("transport", transport);
        if (reason != null) ev.put("reason", reason);
        notifyListeners("connectionStateChanged", ev);
    }

    private void addUniquePeer(JSObject peer) {
        synchronized (discoveredPeers) {
            String peerId = peer.getString("peerId", "");
            for (JSObject existing : discoveredPeers) {
                if (peerId.equals(existing.getString("peerId", ""))) {
                    return;
                }
            }
            discoveredPeers.add(peer);
        }
        notifyListeners("peerDiscovered", peer);
    }

    private void registerNsdService(String sessionId, String boutiqueName, int port) {
        if (nsdManager == null) return;
        try {
            NsdServiceInfo info = new NsdServiceInfo();
            info.setServiceName("BOUTIKA-" + sessionId);
            info.setServiceType(NSD_SERVICE_TYPE);
            info.setPort(port);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                info.setAttribute("sessionId", sessionId);
                info.setAttribute("boutique", boutiqueName);
            }
            nsdRegListener = new NsdManager.RegistrationListener() {
                @Override
                public void onServiceRegistered(NsdServiceInfo nsdServiceInfo) {}
                @Override
                public void onRegistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {}
                @Override
                public void onServiceUnregistered(NsdServiceInfo arg0) {}
                @Override
                public void onUnregistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {}
            };
            nsdManager.registerService(info, NsdManager.PROTOCOL_DNS_SD, nsdRegListener);
        } catch (Exception ignored) {
        }
    }

    private void startNsdDiscovery() {
        if (nsdManager == null) return;
        try {
            nsdDiscListener = new NsdManager.DiscoveryListener() {
                @Override
                public void onDiscoveryStarted(String regType) {}
                @Override
                public void onServiceFound(NsdServiceInfo service) {
                    if (!service.getServiceType().contains("_boutika")) return;
                    nsdManager.resolveService(service, new NsdManager.ResolveListener() {
                        @Override
                        public void onResolveFailed(NsdServiceInfo serviceInfo, int errorCode) {}
                        @Override
                        public void onServiceResolved(NsdServiceInfo resolved) {
                            InetAddress host = resolved.getHost();
                            if (host == null) return;
                            JSObject peer = new JSObject();
                            peer.put("peerId", "lan-" + resolved.getServiceName());
                            peer.put("deviceName", resolved.getServiceName());
                            peer.put("transport", "wifi_lan");
                            peer.put("host", host.getHostAddress());
                            peer.put("port", resolved.getPort());
                            addUniquePeer(peer);
                        }
                    });
                }
                @Override
                public void onServiceLost(NsdServiceInfo service) {}
                @Override
                public void onDiscoveryStopped(String serviceType) {}
                @Override
                public void onStartDiscoveryFailed(String serviceType, int errorCode) {}
                @Override
                public void onStopDiscoveryFailed(String serviceType, int errorCode) {}
            };
            nsdManager.discoverServices(NSD_SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, nsdDiscListener);
        } catch (Exception ignored) {
        }
    }

    private void stopNsdDiscovery() {
        if (nsdManager != null && nsdDiscListener != null) {
            try {
                nsdManager.stopServiceDiscovery(nsdDiscListener);
            } catch (Exception ignored) {
            }
            nsdDiscListener = null;
        }
    }

    @SuppressLint("MissingPermission")
    private void registerP2pReceiver() {
        if (p2pReceiverRegistered || p2pManager == null || p2pChannel == null) return;
        IntentFilter filter = new IntentFilter();
        filter.addAction(WifiP2pManager.WIFI_P2P_PEERS_CHANGED_ACTION);
        filter.addAction(WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION);

        p2pReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                String action = intent.getAction();
                if (WifiP2pManager.WIFI_P2P_PEERS_CHANGED_ACTION.equals(action)) {
                    try {
                        p2pManager.requestPeers(p2pChannel, (WifiP2pDeviceList peers) -> {
                            for (WifiP2pDevice dev : peers.getDeviceList()) {
                                JSObject peer = new JSObject();
                                peer.put("peerId", "p2p-" + dev.deviceAddress);
                                peer.put("deviceName", dev.deviceName != null ? dev.deviceName : dev.deviceAddress);
                                peer.put("transport", "wifi_p2p");
                                peer.put("deviceAddress", dev.deviceAddress);
                                addUniquePeer(peer);
                            }
                        });
                    } catch (SecurityException ignored) {
                    }
                }
            }
        };
        ContextCompat.registerReceiver(
            getContext(), p2pReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED
        );
        p2pReceiverRegistered = true;
    }

    private String findLocalIpv4Address() {
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces.hasMoreElements()) {
                NetworkInterface iface = ifaces.nextElement();
                if (!iface.isUp() || iface.isLoopback()) continue;
                Enumeration<InetAddress> addrs = iface.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        return addr.getHostAddress();
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    @SuppressLint("MissingPermission")
    private void stopAllInternal() {
        hostingActive = false;
        stopNsdDiscovery();

        if (nsdManager != null && nsdRegListener != null) {
            try {
                nsdManager.unregisterService(nsdRegListener);
            } catch (Exception ignored) {
            }
            nsdRegListener = null;
        }
        if (p2pReceiverRegistered && p2pReceiver != null) {
            try {
                getContext().unregisterReceiver(p2pReceiver);
            } catch (Exception ignored) {
            }
            p2pReceiverRegistered = false;
            p2pReceiver = null;
        }
        if (p2pManager != null && p2pChannel != null) {
            try {
                p2pManager.removeGroup(p2pChannel, null);
            } catch (Exception ignored) {
            }
        }
        synchronized (ioLock) {
            connected = false;
            try {
                if (activeIn != null) activeIn.close();
            } catch (IOException ignored) {}
            try {
                if (activeOut != null) activeOut.close();
            } catch (IOException ignored) {}
            try {
                if (activeTcpSocket != null) activeTcpSocket.close();
            } catch (IOException ignored) {}
            try {
                if (tcpServerSocket != null) tcpServerSocket.close();
            } catch (IOException ignored) {}
            try {
                if (activeBtSocket != null) activeBtSocket.close();
            } catch (IOException ignored) {}
            try {
                if (btServerSocket != null) btServerSocket.close();
            } catch (IOException ignored) {}

            activeIn = null;
            activeOut = null;
            activeTcpSocket = null;
            tcpServerSocket = null;
            activeBtSocket = null;
            btServerSocket = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopAllInternal();
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
