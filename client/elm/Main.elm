module Main exposing (main)

import Board
import Browser
import Browser.Navigation as Nav
import Html exposing (Html, text)
import Html.Attributes as A
import Html.Keyed
import Json.Decode as D
import Page.History as History
import Page.Home as Home
import Page.Match as Match
import Page.Replay as Replay
import Page.Room as Room
import Page.Treasure as Treasure
import Route
import Session exposing (Session)
import Ui exposing (Icon(..))
import Url exposing (Url)
import Words exposing (pick)


type alias Model =
    { key : Nav.Key
    , session : Session
    , page : Page
    }


type Page
    = Home Home.Model
    | Match Match.Model
    | Room Room.Model
    | History History.Model
    | Treasure
    | Replay Replay.Model
    | NotFound


type Msg
    = ClickedLink Browser.UrlRequest
    | ChangedUrl Url
    | ToggledSound
    | FromBoard Board.Msg
    | GotSocket Session.SocketEvent
    | HomeMsg Home.Msg
    | MatchMsg Match.Msg
    | RoomMsg Room.Msg
    | HistoryMsg History.Msg
    | TreasureMsg Treasure.Msg
    | ReplayMsg Replay.Msg


main : Program D.Value Model Msg
main =
    Browser.application
        { init = init
        , update = update
        , subscriptions = subscriptions
        , view = view
        , onUrlRequest = ClickedLink
        , onUrlChange = ChangedUrl
        }


init : D.Value -> Url -> Nav.Key -> ( Model, Cmd Msg )
init flags url key =
    let
        session =
            D.decodeValue Session.decoder flags
                |> Result.withDefault Session.blank
    in
    open url { key = key, session = session, page = NotFound }


open : Url -> Model -> ( Model, Cmd Msg )
open url model =
    let
        go toPage toMsg ( page, cmd ) =
            ( { model | page = toPage page }, Cmd.map toMsg cmd )

        offline ( next, cmd ) =
            ( next, Cmd.batch [ Session.disconnect, cmd ] )
    in
    case Route.fromUrl url of
        Just Route.Home ->
            offline (go Home HomeMsg (Home.init model.session))

        Just (Route.Match size) ->
            go Match MatchMsg (Match.init model.session (clamp 2 4 size))

        Just (Route.Room code) ->
            offline (go Room RoomMsg (Room.init code))

        Just Route.History ->
            offline (go History HistoryMsg (History.init model.session))

        Just Route.Treasure ->
            offline ( { model | page = Treasure }, Cmd.none )

        Just (Route.Replay code) ->
            offline (go Replay ReplayMsg (Replay.init code))

        Nothing ->
            offline ( { model | page = NotFound }, Cmd.none )


update : Msg -> Model -> ( Model, Cmd Msg )
update msg model =
    let
        with toPage toMsg ( page, cmd ) =
            ( { model | page = toPage page }, Cmd.map toMsg cmd )
    in
    case ( msg, model.page ) of
        ( ClickedLink (Browser.Internal url), _ ) ->
            ( model, Nav.pushUrl model.key (Url.toString url) )

        ( ClickedLink (Browser.External href), _ ) ->
            ( model, Nav.load href )

        ( ChangedUrl url, _ ) ->
            open url model

        ( ToggledSound, _ ) ->
            let
                session =
                    model.session

                toggled =
                    { session | muted = not session.muted }
            in
            ( { model | session = toggled }, Session.save toggled )

        ( FromBoard event, Room _ ) ->
            update (RoomMsg (Room.fromBoard event)) model

        ( FromBoard event, Replay _ ) ->
            update (ReplayMsg (Replay.fromBoard event)) model

        ( GotSocket event, Room _ ) ->
            update (RoomMsg (Room.socket event)) model

        ( GotSocket event, Match _ ) ->
            update (MatchMsg (Match.socket event)) model

        ( HomeMsg sub, Home page ) ->
            let
                ( next, session, cmd ) =
                    Home.update model.key sub model.session page
            in
            ( { model | page = Home next, session = session }, Cmd.map HomeMsg cmd )

        ( MatchMsg sub, Match page ) ->
            with Match MatchMsg (Match.update model.key model.session sub page)

        ( RoomMsg sub, Room page ) ->
            let
                ( next, session, cmd ) =
                    Room.update model.key model.session sub page
            in
            ( { model | page = Room next, session = session }, Cmd.map RoomMsg cmd )

        ( HistoryMsg sub, History page ) ->
            with History HistoryMsg (History.update model.session sub page)

        ( TreasureMsg sub, Treasure ) ->
            let
                ( session, cmd ) =
                    Treasure.update sub model.session
            in
            ( { model | session = session }, Cmd.map TreasureMsg cmd )

        ( ReplayMsg sub, Replay page ) ->
            with Replay ReplayMsg (Replay.update model.session sub page)

        _ ->
            -- A late reply for a page the player has already left.
            ( model, Cmd.none )


subscriptions : Model -> Sub Msg
subscriptions model =
    Sub.batch
        [ Session.socket GotSocket
        , case model.page of
            Room _ ->
                Sub.map RoomMsg Room.subscriptions

            Replay _ ->
                Sub.map ReplayMsg Replay.subscriptions

            _ ->
                Sub.none
        ]


view : Model -> Browser.Document Msg
view model =
    let
        w =
            pick model.session.lang

        ( name, title, content ) =
            viewPage model
    in
    { title = title
    , body =
        [ -- The board stays mounted across pages, so the 3D scene is only built once.
          Html.Keyed.node "div"
            [ A.class ("app on-" ++ name) ]
            [ ( "board", Html.map FromBoard (Board.view model.session (boardConfig model.session model.page)) )
            , ( "sound"
              , Html.div [ A.class "sound" ]
                    [ Ui.iconButton
                        (if model.session.muted then
                            { label = w "आवाज़ चालू करें" "Turn sound on", icon = Muted, onPress = ToggledSound }

                         else
                            { label = w "आवाज़ बंद करें" "Turn sound off", icon = Sound, onPress = ToggledSound }
                        )
                    ]
              )
            , ( name, content )
            ]
        ]
    }


boardConfig : Session -> Page -> Board.Config
boardConfig session page =
    case page of
        Room room ->
            Room.board room

        Replay replay ->
            Replay.board replay

        _ ->
            let
                idle =
                    Board.idle
            in
            -- The player's own doll sits with the pawns they have chosen.
            { idle
                | dolls =
                    List.map
                        (\doll ->
                            if doll.face == session.face then
                                { doll | look = session.pawnSet }

                            else
                                doll
                        )
                        idle.dolls
            }


viewPage : Model -> ( String, String, Html Msg )
viewPage model =
    let
        w =
            pick model.session.lang

        titled name =
            name ++ w " · लूडो" " · Ludo"
    in
    case model.page of
        Home page ->
            ( "home", w "लूडो" "Ludo", Html.map HomeMsg (Home.view model.session page) )

        Match page ->
            ( "match", titled (w "साथी ढूँढ रहे हैं" "Finding players"), Html.map MatchMsg (Match.view model.session page) )

        Room page ->
            ( "room", titled page.code, Html.map RoomMsg (Room.view model.session page) )

        History page ->
            ( "history", titled (w "पुराने खेल" "Past games"), Html.map HistoryMsg (History.view model.session page) )

        Treasure ->
            ( "treasure", titled (w "ख़ज़ाना" "Treasure"), Html.map TreasureMsg (Treasure.view model.session) )

        Replay page ->
            ( "replay", titled (w "खेल दोबारा" "Replay"), Html.map ReplayMsg (Replay.view model.session page) )

        NotFound ->
            ( "missing"
            , titled (w "नहीं मिला" "Not found")
            , Html.main_ [ A.class "centre" ]
                [ Ui.notice (w "यहाँ कुछ नहीं है" "Nothing here")
                    [ Html.p [] [ text (w "यह पन्ना नहीं मिला।" "That page does not exist.") ]
                    , Ui.linkButton { label = w "शुरुआत पर जाएँ" "Go to the start", class = "primary", href = "/" }
                    ]
                ]
            )
